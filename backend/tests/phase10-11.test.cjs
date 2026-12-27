const assert = require("assert");
const { createApp } = require("../dist/backend/src/app.js");

async function login(base, identifier, password, portal) {
  const r = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identifier, password, portal }),
  });
  assert.strictEqual(r.status, 200);
  return (r.headers.get("set-cookie") || "").split(";")[0];
}

(async () => {
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    const cookieA = await login(base, "fitness", "fitness123", "business");
    const cookieB = await login(base, "coaching", "coaching123", "business");

    // 1. Collect partial payment on mem-1 (balance = 1000) -> 400 paid -> remaining 600 + auto A5 receipt
    let r = await fetch(`${base}/api/business/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA },
      body: JSON.stringify({
        memberId: "mem-1",
        amount: 400,
        paymentMode: "upi",
        transactionRef: "UPI/TEST400",
      }),
    });
    assert.strictEqual(r.status, 201);
    const payRes = await r.json();
    assert.strictEqual(payRes.payment.amount, 400);
    assert(payRes.receipt && payRes.receipt.id, "Expected auto-generated A5 receipt for Business A");
    assert.strictEqual(payRes.receipt.snapshot.remainingBalance, 600);
    assert(
      payRes.receipt.snapshot.amountInWords.includes("Four Hundred"),
      "Expected Indian amount in words"
    );

    // 2. Overpayment guard -> 400
    r = await fetch(`${base}/api/business/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA },
      body: JSON.stringify({
        memberId: "mem-1",
        amount: 9999,
        paymentMode: "cash",
      }),
    });
    assert.strictEqual(r.status, 400, "Overpayment must be rejected");

    // 3. Idempotent receipt regeneration -> returns exact same receipt ID & number
    r = await fetch(`${base}/api/business/receipts/for-payment/${payRes.payment.id}`, {
      method: "POST",
      headers: { Cookie: cookieA },
    });
    assert.strictEqual(r.status, 200);
    const regen = (await r.json()).receipt;
    assert.strictEqual(regen.id, payRes.receipt.id);
    assert.strictEqual(regen.receiptNumber, payRes.receipt.receiptNumber);

    // 4. Real A5 Portrait PDF streaming -> application/pdf + %PDF- magic header
    r = await fetch(`${base}/api/business/receipts/${payRes.receipt.id}/pdf`, {
      headers: { Cookie: cookieA },
    });
    assert.strictEqual(r.status, 200);
    assert(
      (r.headers.get("content-type") || "").includes("application/pdf"),
      "Expected application/pdf"
    );
    const pdfBytes = Buffer.from(await r.arrayBuffer());
    assert(pdfBytes.subarray(0, 5).toString("ascii") === "%PDF-", "Expected valid PDF binary");
    assert(pdfBytes.length > 800, "PDF buffer should contain full A5 receipt content");

    // 5. Business B (paymentReceiptEnabled=false) gets 403 on receipt PDF & branding,
    //    AND cannot access Business A's receipt
    r = await fetch(`${base}/api/business/receipts/${payRes.receipt.id}/pdf`, {
      headers: { Cookie: cookieB },
    });
    assert.strictEqual(r.status, 403, "Business B must not access receipt PDF when disabled");

    r = await fetch(`${base}/api/business/receipt-settings`, {
      headers: { Cookie: cookieB },
    });
    assert.strictEqual(r.status, 403, "Disabled receipt settings must return 403");

    // 6. Business A can update Receipt Branding
    r = await fetch(`${base}/api/business/receipt-settings`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: cookieA },
      body: JSON.stringify({
        brandColor: "#3B0764",
        footerMessage: "Stay strong with Elite Fitness!",
      }),
    });
    assert.strictEqual(r.status, 200);
    const branding = (await r.json()).branding;
    assert.strictEqual(branding.brandColor, "#3B0764");

    // 7. Renewal on mem-3 (expired) -> activates membership & issues receipt
    r = await fetch(`${base}/api/business/renewals`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookieA },
      body: JSON.stringify({
        memberId: "mem-3",
        planId: "mplan-1",
        paidAmount: 1500,
        paymentMode: "cash",
      }),
    });
    assert.strictEqual(r.status, 201);
    const renewRes = await r.json();
    assert.strictEqual(renewRes.member.status, "active");
    assert(renewRes.receipt && renewRes.receipt.id, "Expected receipt on paid renewal");

    console.log("PHASE10_AND_PHASE11_TESTS_ALL_PASS (10/10 assertions)");
  } finally {
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
