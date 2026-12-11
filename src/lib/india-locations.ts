export const INDIA_STATES = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal", "Andaman and Nicobar Islands", "Chandigarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
] as const;

export const INDIA_CITIES: Record<string, string[]> = {
  "Andhra Pradesh": ["Visakhapatnam", "Vijayawada", "Tirupati", "Guntur", "Other"],
  Assam: ["Guwahati", "Dibrugarh", "Silchar", "Other"],
  Bihar: ["Patna", "Gaya", "Muzaffarpur", "Other"],
  Delhi: ["New Delhi", "Delhi", "Other"],
  Gujarat: ["Ahmedabad", "Surat", "Vadodara", "Rajkot", "Other"],
  Haryana: ["Gurugram", "Faridabad", "Panipat", "Other"],
  Karnataka: ["Bengaluru", "Mysuru", "Mangaluru", "Hubballi", "Other"],
  Kerala: ["Thiruvananthapuram", "Kochi", "Kozhikode", "Other"],
  "Madhya Pradesh": ["Bhopal", "Indore", "Gwalior", "Jabalpur", "Other"],
  Maharashtra: ["Mumbai", "Pune", "Nagpur", "Nashik", "Other"],
  Odisha: ["Bhubaneswar", "Cuttack", "Rourkela", "Other"],
  Punjab: ["Amritsar", "Ludhiana", "Jalandhar", "Other"],
  Rajasthan: ["Jaipur", "Jodhpur", "Udaipur", "Kota", "Other"],
  "Tamil Nadu": ["Chennai", "Coimbatore", "Madurai", "Salem", "Other"],
  Telangana: ["Hyderabad", "Warangal", "Nizamabad", "Other"],
  "Uttar Pradesh": ["Lucknow", "Noida", "Kanpur", "Agra", "Varanasi", "Other"],
  Uttarakhand: ["Dehradun", "Haridwar", "Haldwani", "Other"],
  "West Bengal": ["Kolkata", "Siliguri", "Durgapur", "Other"],
};

export function citiesForState(state: string) {
  return INDIA_CITIES[state] || ["Other"];
}

export function isValidIndianPin(value: string) {
  return /^\d{6}$/.test(value.trim());
}
