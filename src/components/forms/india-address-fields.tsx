"use client";

import { INDIA_STATES, citiesForState, isValidIndianPin } from "@/lib/india-locations";

export function IndiaAddressFields({ state, city, pinCode, onChange }: { state: string; city: string; pinCode: string; onChange: (next: { state: string; city: string; pinCode: string }) => void }) {
  const cities = citiesForState(state);
  return <>
    <label className="field">Country<select className="h-10 rounded-lg border border-[#EAE5EF] bg-white px-3" value="India" disabled><option>India</option></select></label>
    <label className="field">State<select className="h-10 rounded-lg border border-[#EAE5EF] bg-white px-3" value={state} onChange={(event) => onChange({ state: event.target.value, city: "", pinCode })}><option value="">Select state</option>{INDIA_STATES.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
    <label className="field">City<select className="h-10 rounded-lg border border-[#EAE5EF] bg-white px-3" value={city} onChange={(event) => onChange({ state, city: event.target.value, pinCode })} disabled={!state}><option value="">Select city</option>{cities.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
    <label className="field">PIN code<InputLike value={pinCode} invalid={pinCode.length > 0 && !isValidIndianPin(pinCode)} onChange={(value) => onChange({ state, city, pinCode: value.replace(/\D/g, "").slice(0, 6) })} /></label>
  </>;
}

function InputLike({ value, onChange, invalid }: { value: string; onChange: (value: string) => void; invalid: boolean }) {
  return <><input inputMode="numeric" autoComplete="postal-code" className={`h-10 rounded-lg border bg-white px-3 text-sm outline-none ${invalid ? "border-rose-400" : "border-[#EAE5EF]"}`} value={value} onChange={(event) => onChange(event.target.value)} />{invalid && <span className="text-[11px] font-medium text-rose-600">Enter a valid 6-digit PIN.</span>}</>;
}
