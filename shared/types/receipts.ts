export interface ReceiptBrandingConfig {
  businessName: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  brandColor: string;
  footerMessage: string;
  signatureLabel: string;
}

export interface PaymentReceiptSnapshot {
  receiptNumber: string;
  receiptDate: string;
  paymentDate: string;
  memberName: string;
  memberCode: string;
  memberPhone: string;
  planName: string;
  paymentMethod: string;
  transactionRef: string;
  amountReceived: number;
  remainingBalance: number;
  amountInWords: string;
  branding: ReceiptBrandingConfig;
}

export interface PaymentReceiptRecord {
  id: string;
  businessId: string;
  memberId: string;
  memberPaymentId: string;
  receiptNumber: string;
  snapshot: PaymentReceiptSnapshot;
  issuedByName: string;
  issuedAt: string;
}
