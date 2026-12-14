"use client";

import {
  Business,
  BloodGroup,
  Member,
  Membership,
  MembershipPlan,
  MemberPayment,
  PaymentMode,
  MemberFollowup,
  Lead,
  MessageTemplate,
  ActivityLog,
  BusinessMemberSnapshot,
  MembershipPause,
  SaaSPlan,
  SaaSPayment,
} from "@/types";
import { validateDateOfBirth } from "@/lib/member-validation";
import { addIsoDateDays, differenceInIsoDays } from "@/lib/membership-pause";
import {
  addCalendarDaysToIsoDate,
  DEFAULT_GRACE_PERIOD_DAYS,
  normalizeGracePeriodDays,
} from "@/lib/membership-grace-period";

// Default Seed Data
const INITIAL_BUSINESSES: Business[] = [
  {
    id: "biz-1",
    name: "Elite Fitness & CrossFit Gym",
    category: "gym",
    phone: "+91 98765 43210",
    email: "contact@elitefit.com",
    address: "Plot 42, 2nd Floor, MG Road, Indiranagar, Bengaluru",
    upi_id: "elitefitness@oksbi",
    upi_name: "Elite Fitness Club",
    status: "active",
    currency: "INR",
    timezone: "Asia/Kolkata",
    attendance_enabled: true,
    created_at: "2026-01-15T10:00:00Z",
    current_plan_name: "Growth Plan",
    subscription_end_date: "2026-12-15",
    total_members_count: 142,
  },
  {
    id: "biz-2",
    name: "Apex Tuition & Coaching Centre",
    category: "coaching",
    phone: "+91 98230 11223",
    email: "admin@apexclasses.in",
    address: "Building B, Sector 14, Rohini, New Delhi",
    upi_id: "apexclasses@icici",
    upi_name: "Apex Coaching Institute",
    status: "active",
    currency: "INR",
    created_at: "2026-02-01T08:30:00Z",
    current_plan_name: "Starter Plan",
    subscription_end_date: "2026-11-28",
    total_members_count: 85,
  },
  {
    id: "biz-3",
    name: "Zenith Yoga & Mindfulness Studio",
    category: "yoga",
    phone: "+91 91234 56789",
    email: "peace@zenithyoga.org",
    address: "7th Avenue, Koregaon Park, Pune",
    upi_id: "zenithyoga@paytm",
    upi_name: "Zenith Wellness",
    status: "trial",
    currency: "INR",
    created_at: "2026-10-25T11:00:00Z",
    current_plan_name: "Free Trial (14 Days)",
    subscription_end_date: "2026-11-20",
    total_members_count: 38,
  },
];

const INITIAL_MEMBERSHIP_PLANS: MembershipPlan[] = [
  {
    id: "plan-1",
    business_id: "biz-1",
    name: "Monthly Gym Access",
    duration_days: 30,
    price: 1800,
    grace_period_days: 3,
    description: "Full gym and cardio floor access for 30 days.",
    is_active: true,
    created_at: "2026-01-15T10:00:00Z",
  },
  {
    id: "plan-2",
    business_id: "biz-1",
    name: "Quarterly Transformation (3 Mo)",
    duration_days: 90,
    price: 4500,
    grace_period_days: 5,
    description: "3 Months unlimited gym + initial fitness assessment.",
    is_active: true,
    created_at: "2026-01-15T10:00:00Z",
  },
  {
    id: "plan-3",
    business_id: "biz-1",
    name: "Annual VIP Membership (1 Year)",
    duration_days: 365,
    price: 15000,
    grace_period_days: 7,
    description: "365 days gym access, locker, and 2 PT guest passes.",
    is_active: true,
    created_at: "2026-01-15T10:00:00Z",
  },
  {
    id: "plan-4",
    business_id: "biz-2",
    name: "Physics & Chemistry Monthly Batch",
    duration_days: 30,
    price: 2500,
    grace_period_days: 3,
    description: "Class 11 & 12 Science coaching with weekend doubt sessions.",
    is_active: true,
    created_at: "2026-02-01T08:30:00Z",
  },
];

const INITIAL_MEMBERS: Member[] = [
  {
    id: "mem-1",
    business_id: "biz-1",
    member_code: "EF-101",
    full_name: "Rohit Sharma",
    phone: "+91 98765 00001",
    email: "rohit.sharma@gmail.com",
    gender: "male",
    date_of_birth: "1994-04-30",
    blood_group: "O+",
    address: "14, 12th Main, HAL 2nd Stage, Indiranagar",
    city: "Bengaluru",
    emergency_contact_name: "Ritika Sharma",
    emergency_contact_phone: "+91 98765 11001",
    join_date: "2026-01-20",
    status: "active",
    notes: "Prefers morning workout (6:30 AM).",
    created_at: "2026-01-20T09:00:00Z",
    current_membership: {
      id: "mship-1",
      business_id: "biz-1",
      member_id: "mem-1",
      plan_id: "plan-2",
      plan_name: "Quarterly Transformation (3 Mo)",
      start_date: "2026-10-01",
      end_date: "2026-12-30",
      grace_until_date: "2027-01-04",
      plan_fee: 4500,
      discount: 0,
      final_amount: 4500,
      paid_amount: 4500,
      balance_amount: 0,
      status: "active",
      action_type: "renewal",
      renewal_date: "2026-10-01",
      created_at: "2026-10-01T10:00:00Z",
    },
  },
  {
    id: "mem-2",
    business_id: "biz-1",
    member_code: "EF-102",
    full_name: "Priya Venkatesh",
    phone: "+91 98765 00002",
    email: "priya.v@outlook.com",
    gender: "female",
    date_of_birth: "1996-08-14",
    blood_group: "A+",
    address: "Flat 304, Palm Meadows, Koramangala",
    city: "Bengaluru",
    emergency_contact_name: "Venkatesh Rao",
    emergency_contact_phone: "+91 98765 11002",
    join_date: "2026-03-10",
    status: "expiring_soon",
    notes: "Renewal due in 3 days. Interested in upgrading to Annual VIP plan.",
    created_at: "2026-03-10T11:00:00Z",
    current_membership: {
      id: "mship-2",
      business_id: "biz-1",
      member_id: "mem-2",
      plan_id: "plan-1",
      plan_name: "Monthly Gym Access",
      start_date: "2026-11-12",
      end_date: "2026-12-11",
      grace_until_date: "2026-12-14",
      plan_fee: 1800,
      discount: 0,
      final_amount: 1800,
      paid_amount: 1800,
      balance_amount: 0,
      status: "expiring_soon",
      action_type: "renewal",
      renewal_date: "2026-11-12",
      created_at: "2026-11-12T10:00:00Z",
    },
  },
  {
    id: "mem-3",
    business_id: "biz-1",
    member_code: "EF-103",
    full_name: "Ankit Verma",
    phone: "+91 98765 00003",
    email: "ankit.v@yahoo.com",
    gender: "male",
    date_of_birth: "1992-11-22",
    blood_group: "B+",
    address: "88, CMH Road, Indiranagar",
    city: "Bengaluru",
    emergency_contact_name: "Suresh Verma",
    emergency_contact_phone: "+91 98765 11003",
    join_date: "2026-05-15",
    status: "grace_period",
    notes: "Expired yesterday. Within 3-day grace period.",
    created_at: "2026-05-15T10:00:00Z",
    current_membership: {
      id: "mship-3",
      business_id: "biz-1",
      member_id: "mem-3",
      plan_id: "plan-1",
      plan_name: "Monthly Gym Access",
      start_date: "2026-11-08",
      end_date: "2026-12-07",
      grace_until_date: "2026-12-10",
      plan_fee: 1800,
      discount: 0,
      final_amount: 1800,
      paid_amount: 1800,
      balance_amount: 0,
      status: "grace_period",
      action_type: "initial",
      created_at: "2026-11-08T10:00:00Z",
    },
  },
  {
    id: "mem-4",
    business_id: "biz-1",
    member_code: "EF-104",
    full_name: "Sneha Mukherjee",
    phone: "+91 98765 00004",
    email: "sneha.m@gmail.com",
    gender: "female",
    date_of_birth: "1995-02-09",
    blood_group: "AB+",
    address: "21, 1st Cross, Domlur Layout",
    city: "Bengaluru",
    emergency_contact_name: "Arun Mukherjee",
    emergency_contact_phone: "+91 98765 11004",
    join_date: "2026-02-12",
    status: "expired",
    notes: "Expired last week. Send follow up WhatsApp.",
    created_at: "2026-02-12T10:00:00Z",
    current_membership: {
      id: "mship-4",
      business_id: "biz-1",
      member_id: "mem-4",
      plan_id: "plan-1",
      plan_name: "Monthly Gym Access",
      start_date: "2026-09-25",
      end_date: "2026-10-25",
      grace_until_date: "2026-10-28",
      plan_fee: 1800,
      discount: 0,
      final_amount: 1800,
      paid_amount: 1800,
      balance_amount: 0,
      status: "expired",
      action_type: "initial",
      created_at: "2026-09-25T10:00:00Z",
    },
  },
  {
    id: "mem-5",
    business_id: "biz-1",
    member_code: "EF-105",
    full_name: "Vikramaditya Nair",
    phone: "+91 98765 00005",
    email: "vikram.nair@hotmail.com",
    gender: "male",
    date_of_birth: "1991-07-19",
    blood_group: "O-",
    address: "7B, Sobha Residency, Ulsoor",
    city: "Bengaluru",
    emergency_contact_name: "Meera Nair",
    emergency_contact_phone: "+91 98765 11005",
    join_date: "2026-11-01",
    status: "active",
    notes: "Paid ₹2,500 partially. ₹2,000 pending balance.",
    created_at: "2026-11-01T10:00:00Z",
    current_membership: {
      id: "mship-5",
      business_id: "biz-1",
      member_id: "mem-5",
      plan_id: "plan-2",
      plan_name: "Quarterly Transformation (3 Mo)",
      start_date: "2026-11-01",
      end_date: "2027-01-30",
      grace_until_date: "2027-02-04",
      plan_fee: 4500,
      discount: 0,
      final_amount: 4500,
      paid_amount: 2500,
      balance_amount: 2000,
      status: "active",
      action_type: "initial",
      created_at: "2026-11-01T10:00:00Z",
    },
  },
  {
    id: "mem-6",
    business_id: "biz-1",
    member_code: "EF-106",
    full_name: "Kavita Deshmukh",
    phone: "+91 98765 00006",
    email: "kavita.deshmukh@gmail.com",
    gender: "female",
    date_of_birth: "1990-09-18",
    blood_group: "B-",
    address: "201, Prestige Shantiniketan, Whitefield",
    city: "Bengaluru",
    emergency_contact_name: "Raghav Deshmukh",
    emergency_contact_phone: "+91 98765 11006",
    join_date: "2025-11-15",
    status: "active",
    notes: "Annual VIP member with ₹1,500 corporate wellness discount. CrossFit evening batch.",
    created_at: "2025-11-15T10:00:00Z",
    current_membership: {
      id: "mship-6",
      business_id: "biz-1",
      member_id: "mem-6",
      plan_id: "plan-3",
      plan_name: "Annual VIP Membership (1 Year)",
      start_date: "2026-11-01",
      end_date: "2027-10-31",
      grace_until_date: "2027-11-07",
      plan_fee: 15000,
      discount: 1500,
      final_amount: 13500,
      paid_amount: 13500,
      balance_amount: 0,
      status: "active",
      action_type: "renewal",
      renewal_date: "2026-11-01",
      created_at: "2026-11-01T11:30:00Z",
    },
  },
  {
    id: "mem-7",
    business_id: "biz-1",
    member_code: "EF-107",
    full_name: "Rohan Kulkarni",
    phone: "+91 98765 00007",
    email: "rohan.k@icloud.com",
    gender: "male",
    date_of_birth: "1997-01-25",
    blood_group: "A-",
    address: "42, 4th Block, Jayanagar",
    city: "Bengaluru",
    emergency_contact_name: "Smita Kulkarni",
    emergency_contact_phone: "+91 98765 11007",
    join_date: "2026-11-09",
    status: "expiring_soon",
    notes: "Expires today! ₹600 balance pending + renewal alert needed.",
    created_at: "2026-11-09T09:15:00Z",
    current_membership: {
      id: "mship-7",
      business_id: "biz-1",
      member_id: "mem-7",
      plan_id: "plan-1",
      plan_name: "Monthly Gym Access",
      start_date: "2026-11-09",
      end_date: "2026-12-08",
      grace_until_date: "2026-12-11",
      plan_fee: 1800,
      discount: 200,
      final_amount: 1600,
      paid_amount: 1000,
      balance_amount: 600,
      status: "expiring_soon",
      action_type: "initial",
      created_at: "2026-11-09T09:15:00Z",
    },
  },
  {
    id: "mem-8",
    business_id: "biz-1",
    member_code: "EF-108",
    full_name: "Neha Kapoor",
    phone: "+91 98765 00008",
    email: "neha.kapoor@gmail.com",
    gender: "female",
    date_of_birth: "1993-06-11",
    blood_group: "AB-",
    address: "9, Lavelle Road, Shanthala Nagar",
    city: "Bengaluru",
    emergency_contact_name: "Kabir Kapoor",
    emergency_contact_phone: "+91 98765 11008",
    join_date: "2026-12-06",
    status: "upcoming",
    notes: "Pre-booked Annual VIP starting Dec 15. Paid ₹10,000 booking advance; ₹5,000 due on start.",
    created_at: "2026-12-06T12:00:00Z",
    current_membership: {
      id: "mship-8",
      business_id: "biz-1",
      member_id: "mem-8",
      plan_id: "plan-3",
      plan_name: "Annual VIP Membership (1 Year)",
      start_date: "2026-12-15",
      end_date: "2027-12-14",
      grace_until_date: "2027-12-21",
      plan_fee: 15000,
      discount: 0,
      final_amount: 15000,
      paid_amount: 10000,
      balance_amount: 5000,
      status: "upcoming",
      action_type: "initial",
      created_at: "2026-12-06T12:00:00Z",
    },
  },
  {
    id: "mem-9",
    business_id: "biz-1",
    member_code: "EF-109",
    full_name: "Siddharth Joshi",
    phone: "+91 98765 00009",
    email: "siddharth.j@proton.me",
    gender: "other",
    date_of_birth: "1998-12-03",
    blood_group: "O+",
    address: "112, 1st Stage, BTM Layout",
    city: "Bengaluru",
    emergency_contact_name: "Ananya Joshi",
    emergency_contact_phone: "+91 98765 11009",
    join_date: "2026-12-05",
    status: "inactive",
    notes: "Profile-only guest registration (completed induction, plan not selected yet).",
    created_at: "2026-12-05T16:40:00Z",
  },
  {
    id: "mem-10",
    business_id: "biz-1",
    member_code: "EF-110",
    full_name: "Zoya Khan",
    phone: "+91 98765 00010",
    email: "zoya.khan@gmail.com",
    gender: "female",
    date_of_birth: "1994-10-19",
    blood_group: "A+",
    address: "54, Richmond Road, Langford Gardens",
    city: "Bengaluru",
    emergency_contact_name: "Imran Khan",
    emergency_contact_phone: "+91 98765 11010",
    join_date: "2026-09-07",
    status: "grace_period",
    notes: "Quarterly plan in 5-day grace window; ₹1,500 balance due.",
    created_at: "2026-09-07T08:00:00Z",
    current_membership: {
      id: "mship-10",
      business_id: "biz-1",
      member_id: "mem-10",
      plan_id: "plan-2",
      plan_name: "Quarterly Transformation (3 Mo)",
      start_date: "2026-09-07",
      end_date: "2026-12-05",
      grace_until_date: "2026-12-10",
      plan_fee: 4500,
      discount: 0,
      final_amount: 4500,
      paid_amount: 3000,
      balance_amount: 1500,
      status: "grace_period",
      action_type: "initial",
      created_at: "2026-09-07T08:00:00Z",
    },
  },
];

const INITIAL_MEMBERSHIPS: Membership[] = [
  ...INITIAL_MEMBERS.map((m) => m.current_membership!).filter(Boolean),
  {
    id: "mship-1-prev",
    business_id: "biz-1",
    member_id: "mem-1",
    plan_id: "plan-2",
    plan_name: "Quarterly Transformation (3 Mo)",
    start_date: "2026-07-02",
    end_date: "2026-09-30",
    grace_until_date: "2026-10-05",
    plan_fee: 4500,
    discount: 300,
    final_amount: 4200,
    paid_amount: 4200,
    balance_amount: 0,
    status: "renewed",
    action_type: "initial",
    renewed_into_id: "mship-1",
    created_at: "2026-07-02T09:15:00Z",
  },
  {
    id: "mship-2-prev",
    business_id: "biz-1",
    member_id: "mem-2",
    plan_id: "plan-1",
    plan_name: "Monthly Gym Access",
    start_date: "2026-09-14",
    end_date: "2026-10-13",
    grace_until_date: "2026-10-16",
    plan_fee: 1800,
    discount: 0,
    final_amount: 1800,
    paid_amount: 1800,
    balance_amount: 0,
    status: "renewed",
    action_type: "initial",
    renewed_into_id: "mship-2",
    created_at: "2026-09-14T10:15:00Z",
  },
];

const INITIAL_MEMBER_FOLLOWUPS: MemberFollowup[] = [
  {
    id: "fup-1",
    business_id: "biz-1",
    member_id: "mem-2",
    note: "Interested in upgrading to Annual VIP plan before current month ends.",
    followup_date: "2026-11-30",
    status: "pending",
    recorded_by_name: "Business Admin",
    created_at: "2026-11-12T09:30:00Z",
  },
  {
    id: "fup-2",
    business_id: "biz-1",
    member_id: "mem-5",
    note: "Remind to clear remaining ₹2,000 balance installment.",
    followup_date: "2026-11-29",
    status: "pending",
    recorded_by_name: "Business Admin",
    created_at: "2026-11-15T11:00:00Z",
  },
];

const INITIAL_PAYMENTS: MemberPayment[] = [
  {
    id: "pay-0",
    business_id: "biz-1",
    membership_id: "mship-1-prev",
    member_id: "mem-1",
    member_name: "Rohit Sharma",
    plan_name: "Quarterly Transformation (3 Mo)",
    amount: 4200,
    payment_mode: "upi",
    transaction_ref: "UPI/510293841",
    status: "paid",
    notes: "Initial quarterly registration payment (₹300 early-bird discount).",
    paid_at: "2026-07-02T09:20:00Z",
  },
  {
    id: "pay-1",
    business_id: "biz-1",
    membership_id: "mship-1",
    member_id: "mem-1",
    member_name: "Rohit Sharma",
    plan_name: "Quarterly Transformation (3 Mo)",
    amount: 4500,
    payment_mode: "upi",
    transaction_ref: "UPI/631245892",
    status: "paid",
    notes: "GPay payment received.",
    paid_at: "2026-10-01T10:15:00Z",
  },
  {
    id: "pay-2",
    business_id: "biz-1",
    membership_id: "mship-2",
    member_id: "mem-2",
    member_name: "Priya Venkatesh",
    plan_name: "Monthly Gym Access",
    amount: 1800,
    payment_mode: "cash",
    transaction_ref: "CASH-REC-482",
    status: "paid",
    notes: "Cash handed to front desk.",
    paid_at: "2026-10-14T10:30:00Z",
  },
  {
    id: "pay-3",
    business_id: "biz-1",
    membership_id: "mship-5",
    member_id: "mem-5",
    member_name: "Vikramaditya Nair",
    plan_name: "Quarterly Transformation (3 Mo)",
    amount: 2500,
    payment_mode: "upi",
    transaction_ref: "UPI/981273910",
    status: "partial",
    notes: "1st installment. Remaining ₹2,000 due by Nov 20.",
    paid_at: "2026-11-01T10:20:00Z",
  },
  {
    id: "pay-4",
    business_id: "biz-1",
    membership_id: "mship-6",
    member_id: "mem-6",
    member_name: "Kavita Deshmukh",
    plan_name: "Annual VIP Membership (1 Year)",
    amount: 13500,
    payment_mode: "manual",
    transaction_ref: "NEFT-HDFC-771902",
    status: "paid",
    notes: "Annual VIP corporate renewal via NEFT (₹1,500 discount).",
    paid_at: "2026-11-01T11:30:00Z",
  },
  {
    id: "pay-5",
    business_id: "biz-1",
    membership_id: "mship-7",
    member_id: "mem-7",
    member_name: "Rohan Kulkarni",
    plan_name: "Monthly Gym Access",
    amount: 1000,
    payment_mode: "cash",
    transaction_ref: "CASH-REC-519",
    status: "partial",
    notes: "Partial cash payment (₹200 student discount, ₹600 pending).",
    paid_at: "2026-11-09T09:20:00Z",
  },
  {
    id: "pay-6",
    business_id: "biz-1",
    membership_id: "mship-8",
    member_id: "mem-8",
    member_name: "Neha Kapoor",
    plan_name: "Annual VIP Membership (1 Year)",
    amount: 10000,
    payment_mode: "upi",
    transaction_ref: "UPI/892044118",
    status: "partial",
    notes: "Booking advance for Dec 15 Annual VIP start date.",
    paid_at: "2026-12-06T12:05:00Z",
  },
];

const INITIAL_LEADS: Lead[] = [
  {
    id: "lead-1",
    business_id: "biz-1",
    full_name: "Arjun Rampal",
    phone: "+91 98111 22233",
    email: "arjun.ram@outlook.com",
    source: "walk_in",
    status: "new",
    interested_plan_id: "plan-2",
    next_followup_date: "2026-12-09T10:00:00Z",
    notes: "Visited today morning. Wants evening workout batch.",
    created_at: "2026-12-08T09:30:00Z",
  },
  {
    id: "lead-2",
    business_id: "biz-1",
    full_name: "Deepika Singh",
    phone: "+91 98222 33344",
    email: "deepika.s@gmail.com",
    source: "instagram",
    status: "trial",
    interested_plan_id: "plan-1",
    next_followup_date: "2026-12-10T17:00:00Z",
    notes: "Booked 1-day free CrossFit trial workout.",
    created_at: "2026-12-07T14:20:00Z",
  },
  {
    id: "lead-3",
    business_id: "biz-1",
    full_name: "Karan Johar",
    phone: "+91 98333 44455",
    email: "karan.j@gmail.com",
    source: "referral",
    status: "follow_up",
    interested_plan_id: "plan-3",
    next_followup_date: "2026-12-08T11:00:00Z",
    notes: "Referred by Rohit Sharma. Negotiating 10% discount on Annual plan.",
    created_at: "2026-12-05T16:00:00Z",
  },
  {
    id: "lead-4",
    business_id: "biz-1",
    full_name: "Neha Kapoor",
    phone: "+91 98765 00008",
    email: "neha.kapoor@gmail.com",
    source: "public_enquiry_form",
    status: "converted",
    interested_plan_id: "plan-3",
    converted_member_id: "mem-8",
    notes: "Converted via QR Public Enquiry Form to Annual VIP Membership.",
    created_at: "2026-12-04T12:15:00Z",
  },
  {
    id: "lead-5",
    business_id: "biz-1",
    full_name: "Manish Tiwari",
    phone: "+91 98444 55566",
    email: "manish.t@gmail.com",
    source: "google",
    status: "dropped",
    interested_plan_id: "plan-1",
    notes: "Relocated to another neighbourhood.",
    created_at: "2026-11-28T15:00:00Z",
  },
];

const INITIAL_TEMPLATES: MessageTemplate[] = [
  {
    id: "tmpl-1",
    business_id: "biz-1",
    template_key: "renewal_reminder",
    title: "Renewal Reminder",
    content:
      "Dear {member_name}, your {plan_name} at {business_name} expires on {expiry_date}. To continue uninterrupted access and avoid late fees, please renew today: Pay via UPI to {upi_id} or visit the front desk. Thank you!",
    is_default: true,
  },
  {
    id: "tmpl-2",
    business_id: "biz-1",
    template_key: "grace_alert",
    title: "Grace Period Urgent Alert",
    content:
      "Hello {member_name}, your membership at {business_name} expired on {expiry_date}. You are currently in the 3-day grace period. Please clear pending dues of {pending_amount} via UPI {upi_id} or front desk to keep your access active.",
    is_default: true,
  },
  {
    id: "tmpl-3",
    business_id: "biz-1",
    template_key: "payment_receipt",
    title: "Payment Receipt",
    content:
      "Hi {member_name}, thank you for your payment of {pending_amount} at {business_name} for {plan_name}. Reference: {ref_no}. Your membership is valid until {expiry_date}. Have a great session!",
    is_default: true,
  },
  {
    id: "tmpl-4",
    business_id: "biz-1",
    template_key: "lead_welcome",
    title: "Lead Welcome & Inquiry Follow-up",
    content:
      "Hello {member_name}, thank you for your inquiry with {business_name}! We'd love to invite you for a free walkthrough and trial session. Let us know a convenient time to schedule. Best regards!",
    is_default: true,
  },
];

const INITIAL_LOGS: ActivityLog[] = [
  {
    id: "log-1",
    business_id: "biz-1",
    user_name: "Business Admin",
    entity_type: "payment",
    entity_id: "pay-3",
    member_id: "mem-5",
    action: "Collected ₹2,500",
    description: "Partial payment recorded for Vikramaditya Nair (UPI)",
    created_at: "2026-11-01T10:20:00Z",
  },
  {
    id: "log-2",
    business_id: "biz-1",
    user_name: "Business Admin",
    entity_type: "member",
    entity_id: "mem-5",
    member_id: "mem-5",
    action: "New Member Added",
    description: "Registered Vikramaditya Nair with Quarterly Plan",
    created_at: "2026-11-01T10:00:00Z",
  },
  {
    id: "log-2b",
    business_id: "biz-1",
    user_name: "Business Admin",
    entity_type: "renewal",
    entity_id: "mship-1",
    member_id: "mem-1",
    action: "Membership Renewed",
    description: "Renewed Rohit Sharma on Quarterly Transformation (3 Mo) until 2026-12-30",
    created_at: "2026-10-01T10:00:00Z",
  },
  {
    id: "log-3",
    business_id: "biz-1",
    user_name: "Business Admin",
    entity_type: "lead",
    entity_id: "lead-1",
    action: "New Lead Created",
    description: "Walk-in inquiry recorded for Arjun Rampal",
    created_at: "2026-11-11T09:30:00Z",
  },
];

// Super Admin Platform Billing Data
const INITIAL_SAAS_PLANS: SaaSPlan[] = [
  {
    id: "saas-starter",
    name: "Starter",
    price: 999,
    billing_cycle: "monthly",
    is_active: true,
    max_members: 100,
    max_staff: 2,
    features: ["Up to 100 Members", "WhatsApp Click-to-Chat", "UPI Dynamic QR", "Excel/CSV Export", "Single Branch"],
  },
  {
    id: "saas-growth",
    name: "Growth",
    price: 1999,
    billing_cycle: "monthly",
    is_popular: true,
    is_active: true,
    max_members: 500,
    max_staff: 5,
    features: ["Up to 500 Members", "Lead Pipeline & Conversion", "Automated Grace Reminders", "Multi-Staff Access", "Priority Support"],
  },
  {
    id: "saas-pro",
    name: "Pro Enterprise",
    price: 3499,
    billing_cycle: "monthly",
    is_active: true,
    max_members: 2000,
    max_staff: 15,
    features: ["Unlimited Members", "Custom Branding", "Optional Razorpay Integration", "Audit Logs", "Dedicated Account Manager"],
  },
];

const INITIAL_SAAS_PAYMENTS: SaaSPayment[] = [
  {
    id: "saas-pay-1",
    subscription_id: "sub-1",
    business_id: "biz-1",
    business_name: "Elite Fitness & CrossFit Gym",
    amount: 1999,
    payment_method: "upi",
    reference_no: "UPI-SAAS-9812",
    invoice_number: "INV-2026-001",
    status: "completed",
    paid_at: "2026-10-15T12:00:00Z",
  },
  {
    id: "saas-pay-2",
    subscription_id: "sub-2",
    business_id: "biz-2",
    business_name: "Apex Tuition & Coaching Centre",
    amount: 999,
    payment_method: "bank_transfer",
    reference_no: "NEFT-HDFC-8821",
    invoice_number: "INV-2026-002",
    status: "completed",
    paid_at: "2026-10-28T14:30:00Z",
  },
];

const STORAGE_KEY = "membership_renewal_saas_store_v1";

interface StoreState {
  currentBusinessId: string;
  businesses: Business[];
  membershipPlans: MembershipPlan[];
  members: Member[];
  memberships: Membership[];
  membershipPauses: MembershipPause[];
  memberFollowups: MemberFollowup[];
  payments: MemberPayment[];
  leads: Lead[];
  templates: MessageTemplate[];
  logs: ActivityLog[];
  saasPlans: SaaSPlan[];
  saasPayments: SaaSPayment[];
}

class DataStore {
  private state: StoreState;
  private readonly serverSnapshot: StoreState;
  private hydrated = false;
  private listeners: Set<() => void> = new Set();

  constructor() {
    // Keep SSR and initial client hydration deterministic across Suspense boundaries.
    this.serverSnapshot = structuredClone(this.getDefaultState());
    this.state = this.getDefaultState();
  }

  private getDefaultState(): StoreState {
    return {
      currentBusinessId: "biz-1",
      businesses: INITIAL_BUSINESSES,
      membershipPlans: INITIAL_MEMBERSHIP_PLANS,
      members: INITIAL_MEMBERS,
      memberships: INITIAL_MEMBERSHIPS,
      membershipPauses: [],
      memberFollowups: INITIAL_MEMBER_FOLLOWUPS,
      payments: INITIAL_PAYMENTS,
      leads: INITIAL_LEADS,
      templates: INITIAL_TEMPLATES,
      logs: INITIAL_LOGS,
      saasPlans: INITIAL_SAAS_PLANS,
      saasPayments: INITIAL_SAAS_PAYMENTS,
    };
  }

  public hydrateFromStorage() {
    if (typeof window === "undefined" || this.hydrated) return;
    this.hydrated = true;

    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return;

    try {
      const parsed = JSON.parse(saved) as Partial<StoreState>;
      const defaults = this.getDefaultState();
      const members = Array.isArray(parsed.members) ? parsed.members : defaults.members;

      // Non-destructively backfill membership history array if migrating from an older snapshot
      let memberships: Membership[];
      if (Array.isArray(parsed.memberships) && parsed.memberships.length > 0) {
        memberships = parsed.memberships;
      } else {
        const fromMembers = members
          .map((m) => m.current_membership)
          .filter((ms): ms is Membership => Boolean(ms));
        const existingIds = new Set(fromMembers.map((ms) => ms.id));
        memberships = [
          ...fromMembers,
          ...INITIAL_MEMBERSHIPS.filter((ms) => !existingIds.has(ms.id)),
        ];
      }

      const memberFollowups = Array.isArray(parsed.memberFollowups)
        ? parsed.memberFollowups
        : defaults.memberFollowups;

      this.state = {
        ...defaults,
        ...parsed,
        members,
        memberships,
        membershipPauses: Array.isArray(parsed.membershipPauses)
          ? parsed.membershipPauses
          : defaults.membershipPauses,
        memberFollowups,
      };
      this.notify();
    } catch (e) {
      console.error("Failed to parse stored state, using defaults", e);
    }
  }

  private saveState() {
    this.state = { ...this.state };
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch (err) {
        // Prevent uncaught QuotaExceededError crash when base64 photos fill browser quota
        console.warn("Unable to persist local cache (storage quota exceeded).", err);
      }
    }
    this.notify();
  }

  /**
   * Purges cached business/member PII from browser localStorage on sign-out
   * to prevent cross-tenant leakage on shared reception computers.
   */
  public clearPersistedStorage() {
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    }
    this.hydrated = true;
    this.state = this.getDefaultState();
    this.notify();
  }

  private notify() {
    this.listeners.forEach((listener) => listener());
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getState(): StoreState {
    return this.state;
  }

  public getServerSnapshot(): StoreState {
    return this.serverSnapshot;
  }

  public setAuthenticatedBusinessId(businessId: string) {
    if (this.state.currentBusinessId === businessId) return;
    this.state.currentBusinessId = businessId;
    this.saveState();
  }

  public replaceBusinessMemberSnapshot(businessId: string, snapshot: BusinessMemberSnapshot) {
    const belongsToBusiness = (item: { business_id: string }) => item.business_id === businessId;
    this.state.members = [
      ...this.state.members.filter((member) => !belongsToBusiness(member)),
      ...snapshot.members,
    ];
    this.state.memberships = [
      ...this.state.memberships.filter((membership) => !belongsToBusiness(membership)),
      ...snapshot.memberships,
    ];
    this.state.membershipPauses = [
      ...this.state.membershipPauses.filter((pause) => !belongsToBusiness(pause)),
      ...snapshot.membershipPauses,
    ];
    this.state.payments = [
      ...this.state.payments.filter((payment) => !belongsToBusiness(payment)),
      ...snapshot.payments,
    ];
    this.state.membershipPlans = [
      ...this.state.membershipPlans.filter((plan) => !belongsToBusiness(plan)),
      ...snapshot.plans,
    ];
    this.state.memberFollowups = [
      ...this.state.memberFollowups.filter((followup) => !belongsToBusiness(followup)),
      ...snapshot.memberFollowups,
    ];
    const memberLogTypes = new Set(["member", "membership", "payment", "renewal", "followup"]);
    this.state.logs = [
      ...this.state.logs.filter(
        (log) => log.business_id !== businessId || !memberLogTypes.has(log.entity_type)
      ),
      ...snapshot.logs,
    ];
    if (Array.isArray(snapshot.templates)) {
      this.state.templates = [
        ...this.state.templates.filter((tmpl) => !belongsToBusiness(tmpl)),
        ...snapshot.templates,
      ];
    }
    this.saveState();
  }

  public prependLeadFromServer(lead: Lead) {
    if (this.state.leads.some((l) => l.id === lead.id)) return;
    this.state.leads = [lead, ...this.state.leads];
    this.saveState();
  }

  public getCurrentBusiness(): Business | undefined {
    return this.state.businesses.find((b) => b.id === this.state.currentBusinessId);
  }

  public resetToDefaults() {
    if (typeof window !== "undefined") {
      localStorage.removeItem(STORAGE_KEY);
    }
    this.state = this.getDefaultState();
    this.saveState();
  }

  // Business Operational Actions
  public addMember(params: {
    id?: string;
    fullName: string;
    phone: string;
    email?: string;
    photoUrl?: string;
    gender?: "male" | "female" | "other";
    dateOfBirth?: string;
    bloodGroup?: BloodGroup;
    address?: string;
    city?: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    planId: string;
    paidAmount: number;
    paymentMode: "cash" | "upi" | "manual" | "other" | "razorpay";
    discount?: number;
    notes?: string;
    gracePeriodConfig?: { enabled: boolean; days: number };
  }): Member {
    const businessId = this.state.currentBusinessId;
    const currentBiz = this.state.businesses.find((b) => b.id === businessId);
    const dobCheck = validateDateOfBirth(params.dateOfBirth, {
      timezone: currentBiz?.timezone,
    });
    if (!dobCheck.ok) {
      throw new Error(dobCheck.error);
    }
    const plan = this.state.membershipPlans.find((p) => p.id === params.planId);
    if (!plan) throw new Error("Plan not found");

    const memberId = params.id || "mem-" + Date.now();
    const membershipId = "mship-" + Date.now();
    const count = this.state.members.filter((m) => m.business_id === businessId).length + 1;
    const memberCode = `M-${100 + count}`;

    const today = new Date();
    const startDate = today.toISOString().split("T")[0];
    const endDateObj = new Date(today);
    endDateObj.setDate(endDateObj.getDate() + plan.duration_days);
    const endDate = endDateObj.toISOString().split("T")[0];

    const gracePeriodEnabled =
      params.gracePeriodConfig?.enabled ?? currentBiz?.grace_period_enabled === true;
    const configuredGraceDays =
      params.gracePeriodConfig?.days ?? currentBiz?.grace_period_days;
    const graceDays = gracePeriodEnabled
      ? configuredGraceDays === undefined
        ? DEFAULT_GRACE_PERIOD_DAYS
        : normalizeGracePeriodDays(configuredGraceDays)
      : 0;
    if (graceDays === null) throw new Error("Grace Period duration must be between 1 and 90 days.");
    const graceDate = addCalendarDaysToIsoDate(endDate, graceDays);

    const discount = params.discount || 0;
    const finalAmount = Math.max(0, plan.price - discount);
    const paidAmount = Math.min(params.paidAmount, finalAmount);
    const balanceAmount = Math.max(0, finalAmount - paidAmount);

    const membership: Membership = {
      id: membershipId,
      business_id: businessId,
      member_id: memberId,
      plan_id: plan.id,
      plan_name: plan.name,
      start_date: startDate,
      end_date: endDate,
      grace_until_date: graceDate,
      plan_fee: plan.price,
      discount: discount,
      final_amount: finalAmount,
      paid_amount: paidAmount,
      balance_amount: balanceAmount,
      status: "active",
      action_type: "initial",
      notes: params.notes,
      created_at: new Date().toISOString(),
    };

    const newMember: Member = {
      id: memberId,
      business_id: businessId,
      member_code: memberCode,
      full_name: params.fullName,
      phone: params.phone,
      email: params.email,
      photo_url: params.photoUrl || undefined,
      gender: params.gender,
      date_of_birth: params.dateOfBirth || undefined,
      blood_group: params.bloodGroup || undefined,
      address: params.address || undefined,
      city: params.city || undefined,
      emergency_contact_name: params.emergencyContactName || undefined,
      emergency_contact_phone: params.emergencyContactPhone || undefined,
      join_date: startDate,
      status: "active",
      notes: params.notes,
      created_at: new Date().toISOString(),
      current_membership: membership,
    };

    this.state.members.unshift(newMember);
    this.state.memberships.unshift(membership);

    // Record payment if paidAmount > 0
    if (paidAmount > 0) {
      const payment: MemberPayment = {
        id: "pay-" + Date.now(),
        business_id: businessId,
        membership_id: membershipId,
        member_id: memberId,
        member_name: params.fullName,
        plan_name: plan.name,
        amount: paidAmount,
        payment_mode: params.paymentMode,
        transaction_ref: `${params.paymentMode.toUpperCase()}-${Date.now().toString().slice(-6)}`,
        status: balanceAmount === 0 ? "paid" : "partial",
        notes: "Initial payment upon registration",
        paid_at: new Date().toISOString(),
      };
      this.state.payments.unshift(payment);
    }

    this.logActivity({
      business_id: businessId,
      user_name: "Business Admin",
      entity_type: "member",
      entity_id: memberId,
      member_id: memberId,
      action: "New Member Registered",
      description: `Added ${params.fullName} (${memberCode}) on plan ${plan.name}`,
    });

    this.saveState();
    return newMember;
  }

  public renewMembership(params: {
    memberId: string;
    planId: string;
    paidAmount: number;
    paymentMode: "cash" | "upi" | "manual" | "other" | "razorpay";
    discount?: number;
    extendFromPreviousExpiry?: boolean;
    notes?: string;
    actionType?: "renewal" | "plan_change";
    startDate?: string;
    gracePeriodConfig?: { enabled: boolean; days: number };
  }): Membership {
    const member = this.state.members.find((m) => m.id === params.memberId);
    if (!member) throw new Error("Member not found");
    if (member.status === "paused") {
      throw new Error("Resume the paused membership before renewing or changing it.");
    }
    const plan = this.state.membershipPlans.find((p) => p.id === params.planId);
    if (!plan) throw new Error("Plan not found");

    const previousMembership = member.current_membership;
    const newMembershipId = "mship-" + Date.now();
    const todayIso = new Date().toISOString().split("T")[0];

    // Determine new start date: if extendFromPreviousExpiry and previous membership exists, start the day after previous end date
    let startDateObj = new Date();
    if (params.startDate) {
      const parsed = new Date(`${params.startDate}T00:00:00.000Z`);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== params.startDate) {
        throw new Error("Enter a valid renewal start date.");
      }
      startDateObj = parsed;
    } else if (
      params.extendFromPreviousExpiry &&
      previousMembership &&
      previousMembership.end_date >= todayIso
    ) {
      const prevEnd = new Date(previousMembership.end_date);
      prevEnd.setDate(prevEnd.getDate() + 1);
      startDateObj = prevEnd;
    }
    const startDate = startDateObj.toISOString().split("T")[0];

    const endDateObj = new Date(startDateObj);
    endDateObj.setDate(endDateObj.getDate() + plan.duration_days);
    const endDate = endDateObj.toISOString().split("T")[0];

    const currentBiz = this.state.businesses.find((b) => b.id === member.business_id);
    const gracePeriodEnabled =
      params.gracePeriodConfig?.enabled ?? currentBiz?.grace_period_enabled === true;
    const configuredGraceDays =
      params.gracePeriodConfig?.days ?? currentBiz?.grace_period_days;
    const graceDays = gracePeriodEnabled
      ? configuredGraceDays === undefined
        ? DEFAULT_GRACE_PERIOD_DAYS
        : normalizeGracePeriodDays(configuredGraceDays)
      : 0;
    if (graceDays === null) throw new Error("Grace Period duration must be between 1 and 90 days.");
    const graceDate = addCalendarDaysToIsoDate(endDate, graceDays);

    const discount = params.discount || 0;
    const finalAmount = Math.max(0, plan.price - discount);
    const paidAmount = Math.min(params.paidAmount, finalAmount);
    const balanceAmount = Math.max(0, finalAmount - paidAmount);

    // Archive previous membership non-destructively (never overwrite previous record)
    if (previousMembership) {
      const archivedPrev: Membership = {
        ...previousMembership,
        status: "renewed",
        renewed_into_id: newMembershipId,
      };
      const prevIdx = this.state.memberships.findIndex((ms) => ms.id === previousMembership.id);
      if (prevIdx >= 0) {
        this.state.memberships[prevIdx] = archivedPrev;
      } else {
        this.state.memberships.push(archivedPrev);
      }
    }

    const computedStatus: Membership["status"] = startDate > todayIso ? "upcoming" : "active";
    const actionType = params.actionType || "renewal";

    const newMembership: Membership = {
      id: newMembershipId,
      business_id: member.business_id,
      member_id: member.id,
      plan_id: plan.id,
      plan_name: plan.name,
      start_date: startDate,
      end_date: endDate,
      grace_until_date: graceDate,
      plan_fee: plan.price,
      discount: discount,
      final_amount: finalAmount,
      paid_amount: paidAmount,
      balance_amount: balanceAmount,
      status: computedStatus,
      action_type: actionType,
      renewal_date: todayIso,
      notes: params.notes,
      created_at: new Date().toISOString(),
    };

    this.state.memberships.unshift(newMembership);
    member.current_membership = newMembership;
    member.status = computedStatus === "upcoming" ? "upcoming" : "active";

    // Record renewal/plan change payment if paidAmount > 0
    if (paidAmount > 0) {
      const payment: MemberPayment = {
        id: "pay-" + Date.now(),
        business_id: member.business_id,
        membership_id: newMembershipId,
        member_id: member.id,
        member_name: member.full_name,
        plan_name: plan.name,
        amount: paidAmount,
        payment_mode: params.paymentMode,
        transaction_ref: `${params.paymentMode.toUpperCase()}-${Date.now().toString().slice(-6)}`,
        status: balanceAmount === 0 ? "paid" : "partial",
        notes:
          params.notes ||
          (actionType === "plan_change"
            ? `Plan change payment (${plan.name})`
            : `Renewal payment (${plan.name})`),
        paid_at: new Date().toISOString(),
      };
      this.state.payments.unshift(payment);
    }

    this.logActivity({
      business_id: member.business_id,
      user_name: "Business Admin",
      entity_type: "renewal",
      entity_id: newMembershipId,
      member_id: member.id,
      action: actionType === "plan_change" ? "Plan Changed" : "Membership Renewed",
      description:
        actionType === "plan_change"
          ? `Changed ${member.full_name} to ${plan.name} (${startDate} to ${endDate})`
          : `Renewed ${member.full_name} for ${plan.name} until ${endDate}`,
    });

    this.saveState();
    return newMembership;
  }

  public pauseMembership(params: {
    memberId: string;
    membershipId: string;
    pauseStartDate: string;
    expectedResumeDate?: string;
    reason?: string;
    pausedByName: string;
  }): MembershipPause {
    const member = this.state.members.find((item) => item.id === params.memberId);
    const membership = this.state.memberships.find(
      (item) => item.id === params.membershipId && item.member_id === params.memberId
    );
    const business = member
      ? this.state.businesses.find((item) => item.id === member.business_id)
      : undefined;
    const settings = business?.membership_pause_settings;
    if (
      !member ||
      !membership ||
      business?.membership_pause_enabled !== true ||
      settings?.enabled !== true
    ) {
      throw new Error("Membership Pause is unavailable for this business.");
    }
    if (
      member.current_membership?.id !== membership.id ||
      !["active", "expiring_soon"].includes(membership.status) ||
      membership.end_date < params.pauseStartDate
    ) {
      throw new Error("Only the current, unexpired membership can be paused.");
    }

    const requestedDays = params.expectedResumeDate
      ? differenceInIsoDays(params.pauseStartDate, params.expectedResumeDate)
      : 0;
    if (
      params.expectedResumeDate &&
      (requestedDays < 1 || requestedDays > settings.max_days_per_pause)
    ) {
      throw new Error("Requested pause duration is outside the configured limit.");
    }
    if (settings.reason_required && !params.reason?.trim()) {
      throw new Error("Enter a reason to pause this membership.");
    }

    const history = this.state.membershipPauses.filter(
      (pause) => pause.membership_id === membership.id
    );
    const usedDays = history.reduce((sum, pause) => sum + (pause.paused_days || 0), 0);
    if (
      history.length >= settings.max_pauses_per_membership ||
      usedDays + requestedDays > settings.max_total_days_per_membership ||
      history.some((pause) => pause.status === "paused")
    ) {
      throw new Error("This membership has reached its configured pause limit.");
    }

    const pause: MembershipPause = {
      id: `pause-${Date.now()}`,
      business_id: member.business_id,
      member_id: member.id,
      membership_id: membership.id,
      status: "paused",
      pause_start_date: params.pauseStartDate,
      expected_resume_date: params.expectedResumeDate || null,
      actual_resume_date: null,
      paused_days: null,
      original_end_date: membership.end_date,
      original_grace_until_date: membership.grace_until_date,
      reason: params.reason?.trim() || null,
      paused_by_name: params.pausedByName,
      created_at: new Date().toISOString(),
    };

    membership.status = "paused";
    member.status = "paused";
    member.current_membership = membership;
    this.state.membershipPauses.unshift(pause);
    this.logActivity({
      business_id: member.business_id,
      user_name: params.pausedByName,
      entity_type: "renewal",
      entity_id: membership.id,
      member_id: member.id,
      action: "Membership Paused",
      description: params.expectedResumeDate
        ? `${member.full_name} paused from ${params.pauseStartDate}; expected to resume ${params.expectedResumeDate}.`
        : `${member.full_name} paused from ${params.pauseStartDate}; no expected resume date was provided.`,
    });
    this.saveState();
    return pause;
  }

  public resumeMembership(params: {
    memberId: string;
    membershipId: string;
    resumeDate: string;
    resumedByName: string;
  }): MembershipPause {
    const member = this.state.members.find((item) => item.id === params.memberId);
    const membership = this.state.memberships.find(
      (item) => item.id === params.membershipId && item.member_id === params.memberId
    );
    const pause = this.state.membershipPauses.find(
      (item) =>
        item.member_id === params.memberId &&
        item.membership_id === params.membershipId &&
        item.status === "paused"
    );
    if (!member || !membership || !pause || membership.status !== "paused") {
      throw new Error("No active pause was found for this membership.");
    }

    const pausedDays = differenceInIsoDays(pause.pause_start_date, params.resumeDate);
    if (pausedDays < 0) throw new Error("Resume date cannot be before the pause start date.");
    const business = this.state.businesses.find((item) => item.id === member.business_id);
    const settings = business?.membership_pause_settings;
    if (business?.membership_pause_enabled !== true || settings?.enabled !== true) {
      throw new Error("Membership pause is not enabled for this business.");
    }
    if (pausedDays > settings.max_days_per_pause) {
      throw new Error("Actual pause duration exceeds the configured limit.");
    }
    const resumedHistory = this.state.membershipPauses.filter(
      (item) =>
        item.member_id === params.memberId &&
        item.membership_id === params.membershipId &&
        item.status === "resumed"
    );
    const usedDays = resumedHistory.reduce(
      (sum, item) => sum + (item.paused_days || 0),
      0
    );
    if (
      usedDays + pausedDays > settings.max_total_days_per_membership ||
      resumedHistory.length + 1 > settings.max_pauses_per_membership
    ) {
      throw new Error("This membership has reached its configured pause limit.");
    }
    const adjustedEndDate = addIsoDateDays(membership.end_date, pausedDays);
    const adjustedGraceDate = addIsoDateDays(membership.grace_until_date, pausedDays);
    const status: Membership["status"] =
      params.resumeDate <= adjustedEndDate
        ? "active"
        : params.resumeDate <= adjustedGraceDate
          ? "grace_period"
          : "expired";

    membership.end_date = adjustedEndDate;
    membership.grace_until_date = adjustedGraceDate;
    membership.status = status;
    member.status = status;
    member.current_membership = membership;

    const resumedPause: MembershipPause = {
      ...pause,
      status: "resumed",
      actual_resume_date: params.resumeDate,
      paused_days: pausedDays,
      adjusted_end_date: adjustedEndDate,
      adjusted_grace_until_date: adjustedGraceDate,
      resumed_by_name: params.resumedByName,
      resumed_at: new Date().toISOString(),
    };
    const pauseIndex = this.state.membershipPauses.findIndex((item) => item.id === pause.id);
    this.state.membershipPauses[pauseIndex] = resumedPause;
    this.logActivity({
      business_id: member.business_id,
      user_name: params.resumedByName,
      entity_type: "renewal",
      entity_id: membership.id,
      member_id: member.id,
      action: "Membership Resumed",
      description: `${member.full_name} resumed on ${params.resumeDate} after ${pausedDays} paused day(s). Expiry extended to ${adjustedEndDate}.`,
    });
    this.saveState();
    return resumedPause;
  }

  public updateMemberDetails(
    memberId: string,
    updates: Partial<
      Pick<
        Member,
        | "full_name"
        | "phone"
        | "email"
        | "photo_url"
        | "gender"
        | "date_of_birth"
        | "blood_group"
        | "address"
        | "city"
        | "emergency_contact_name"
        | "emergency_contact_phone"
        | "join_date"
        | "notes"
      >
    >
  ): Member {
    const member = this.state.members.find((m) => m.id === memberId);
    if (!member) throw new Error("Member not found");

    if ("date_of_birth" in updates && updates.date_of_birth) {
      const biz = this.state.businesses.find((b) => b.id === member.business_id);
      const dobCheck = validateDateOfBirth(updates.date_of_birth, {
        timezone: biz?.timezone,
      });
      if (!dobCheck.ok) {
        throw new Error(dobCheck.error);
      }
    }

    const changedFields: string[] = [];
    for (const [key, value] of Object.entries(updates)) {
      const prevVal = (member as unknown as Record<string, unknown>)[key];
      if (value !== undefined && value !== prevVal) {
        (member as unknown as Record<string, unknown>)[key] = value;
        changedFields.push(key.replace(/_/g, " "));
      }
    }

    member.updated_at = new Date().toISOString();

    if (changedFields.length > 0) {
      this.logActivity({
        business_id: member.business_id,
        user_name: "Business Admin",
        entity_type: "member",
        entity_id: member.id,
        member_id: member.id,
        action: "Profile Updated",
        description: `Updated ${member.full_name}'s details (${changedFields.join(", ")})`,
      });
    }

    this.saveState();
    return member;
  }

  public archiveMember(memberId: string, actorName = "Business Admin") {
    const member = this.state.members.find((item) => item.id === memberId);
    if (!member) throw new Error("Member not found");
    member.lifecycle_status = "archived";
    member.archived_at = new Date().toISOString();
    member.archived_by_name = actorName;
    member.updated_at = new Date().toISOString();
    this.logActivity({ business_id: member.business_id, user_name: actorName, entity_type: "member", entity_id: memberId, action: "Archived", description: `Archived ${member.full_name}` });
    this.saveState();
    return member;
  }

  public restoreMember(memberId: string, actorName = "Business Admin") {
    const member = this.state.members.find((item) => item.id === memberId);
    if (!member) throw new Error("Member not found");
    member.lifecycle_status = "active";
    member.archived_at = null;
    member.archived_by_name = null;
    member.updated_at = new Date().toISOString();
    this.logActivity({ business_id: member.business_id, user_name: actorName, entity_type: "member", entity_id: memberId, action: "Restored", description: `Restored ${member.full_name}` });
    this.saveState();
    return member;
  }

  public addMemberFollowup(params: {
    memberId: string;
    note: string;
    followupDate?: string;
    recordedByName?: string;
  }): MemberFollowup {
    const member = this.state.members.find((m) => m.id === params.memberId);
    if (!member) throw new Error("Member not found");

    const nowIso = new Date().toISOString();
    const followup: MemberFollowup = {
      id: "fup-" + Date.now(),
      business_id: member.business_id,
      member_id: member.id,
      note: params.note.trim(),
      followup_date: params.followupDate || undefined,
      status: "pending",
      recorded_by_name: params.recordedByName || "Business Admin",
      created_at: nowIso,
      updated_at: nowIso,
    };

    this.state.memberFollowups.unshift(followup);

    this.logActivity({
      business_id: member.business_id,
      user_name: followup.recorded_by_name,
      entity_type: "followup",
      entity_id: followup.id,
      member_id: member.id,
      action: "Follow-up Added",
      description: `${followup.note}${followup.followup_date ? ` (Scheduled: ${followup.followup_date})` : ""}`,
    });

    this.saveState();
    return followup;
  }

  public toggleMemberFollowupStatus(followupId: string) {
    const fup = this.state.memberFollowups.find((item) => item.id === followupId);
    if (!fup) return;
    fup.status = fup.status === "completed" ? "pending" : "completed";
    fup.updated_at = new Date().toISOString();

    this.logActivity({
      business_id: fup.business_id,
      user_name: "Business Admin",
      entity_type: "followup",
      entity_id: fup.id,
      member_id: fup.member_id,
      action: fup.status === "completed" ? "Follow-up Completed" : "Follow-up Reopened",
      description: fup.note,
    });

    this.saveState();
  }

  public recordPayment(params: {
    membershipId: string;
    amount: number;
    paymentMode: PaymentMode;
    transactionRef?: string;
    notes?: string;
  }): MemberPayment {
    let targetMember: Member | undefined;
    let targetMembership: Membership | undefined;

    // Look in full memberships history first, then fall back to current_membership
    targetMembership = this.state.memberships.find((ms) => ms.id === params.membershipId);
    if (targetMembership) {
      targetMember = this.state.members.find((m) => m.id === targetMembership!.member_id);
    } else {
      for (const m of this.state.members) {
        if (m.current_membership && m.current_membership.id === params.membershipId) {
          targetMember = m;
          targetMembership = m.current_membership;
          break;
        }
      }
    }

    if (!targetMember || !targetMembership) {
      throw new Error("Membership not found");
    }
    if (params.amount > targetMembership.balance_amount) {
      throw new Error(
        `Payment amount exceeds the selected charge outstanding balance of ₹${targetMembership.balance_amount}.`
      );
    }
    const payAmount = params.amount;
    targetMembership.paid_amount += payAmount;
    targetMembership.balance_amount = Math.max(0, targetMembership.final_amount - targetMembership.paid_amount);

    // Keep current_membership synchronized if paying the current term
    if (targetMember.current_membership && targetMember.current_membership.id === targetMembership.id) {
      targetMember.current_membership = { ...targetMembership };
    }

    const payment: MemberPayment = {
      id: "pay-" + Date.now(),
      business_id: targetMember.business_id,
      membership_id: targetMembership.id,
      member_id: targetMember.id,
      member_name: targetMember.full_name,
      plan_name: targetMembership.plan_name,
      amount: payAmount,
      payment_mode: params.paymentMode,
      transaction_ref: params.transactionRef || `${params.paymentMode.toUpperCase()}-${Date.now().toString().slice(-6)}`,
      status: targetMembership.balance_amount === 0 ? "paid" : "partial",
      notes: params.notes || "Balance clearance payment",
      paid_at: new Date().toISOString(),
    };

    this.state.payments.unshift(payment);

    this.logActivity({
      business_id: targetMember.business_id,
      user_name: "Business Admin",
      entity_type: "payment",
      entity_id: payment.id,
      member_id: targetMember.id,
      action: `Collected ₹${payAmount.toLocaleString("en-IN")}`,
      description: `Payment recorded for ${targetMember.full_name} via ${params.paymentMode.toUpperCase()} (${payment.transaction_ref})`,
    });

    this.saveState();
    return payment;
  }

  public addLead(params: {
    fullName: string;
    phone: string;
    email?: string;
    source: Lead["source"];
    interestedPlanId?: string;
    nextFollowupDate?: string;
    notes?: string;
  }): Lead {
    const businessId = this.state.currentBusinessId;
    const newLead: Lead = {
      id: "lead-" + Date.now(),
      business_id: businessId,
      full_name: params.fullName,
      phone: params.phone,
      email: params.email,
      source: params.source,
      status: "new",
      interested_plan_id: params.interestedPlanId,
      next_followup_date: params.nextFollowupDate,
      notes: params.notes,
      created_at: new Date().toISOString(),
    };

    this.state.leads.unshift(newLead);

    this.logActivity({
      business_id: businessId,
      user_name: "Staff",
      entity_type: "lead",
      entity_id: newLead.id,
      action: "New Lead Added",
      description: `Inquiry recorded for ${params.fullName} (${params.source})`,
    });

    this.saveState();
    return newLead;
  }

  public updateLeadStatus(leadId: string, status: Lead["status"], notes?: string) {
    const lead = this.state.leads.find((l) => l.id === leadId);
    if (!lead) return;
    lead.status = status;
    if (notes) lead.notes = notes;
    this.saveState();
  }

  public updateLead(
    leadId: string,
    updates: Partial<
      Pick<
        Lead,
        | "full_name"
        | "phone"
        | "email"
        | "source"
        | "interested_plan_id"
        | "interested_service"
        | "next_followup_date"
        | "notes"
        | "status"
      >
    >
  ) {
    const lead = this.state.leads.find((l) => l.id === leadId);
    if (!lead) return;
    Object.assign(lead, updates);
    this.logActivity({
      business_id: lead.business_id,
      user_name: "Business Admin",
      entity_type: "lead",
      entity_id: lead.id,
      action: "Lead Updated",
      description: `Updated inquiry details for ${lead.full_name}`,
    });
    this.saveState();
  }

  public convertLeadToMember(leadId: string, memberParams: Parameters<DataStore["addMember"]>[0]): Member {
    const lead = this.state.leads.find((l) => l.id === leadId);
    const member = this.addMember(memberParams);
    if (lead) {
      lead.status = "converted";
      lead.converted_member_id = member.id;
    }
    this.saveState();
    return member;
  }

  /**
   * Non-destructively merges server-validated imported members and historical
   * memberships into client state. NEVER creates synthetic payment receipts and
   * NEVER overwrites existing membership/payment/follow-up history on updates.
   */
  public applyImportedMembers(params: {
    jobId: string;
    fileName: string;
    importedMembers: Member[];
    importedMemberships: Membership[];
    updatedMembers: Array<{ id: string; updates: Partial<Member> }>;
  }) {
    const existingIds = new Set(this.state.members.map((m) => m.id));
    const existingMsIds = new Set(this.state.memberships.map((ms) => ms.id));

    for (const m of params.importedMembers) {
      if (!existingIds.has(m.id)) {
        this.state.members.unshift(m);
        existingIds.add(m.id);
      }
    }

    for (const ms of params.importedMemberships) {
      if (!existingMsIds.has(ms.id)) {
        this.state.memberships.unshift(ms);
        existingMsIds.add(ms.id);
      }
    }

    for (const upd of params.updatedMembers) {
      const target = this.state.members.find((m) => m.id === upd.id);
      if (!target) continue;
      if (!target.email && upd.updates.email) target.email = upd.updates.email;
      if (!target.date_of_birth && upd.updates.date_of_birth) {
        target.date_of_birth = upd.updates.date_of_birth;
      }
      if (!target.gender && upd.updates.gender) target.gender = upd.updates.gender;
      if (!target.blood_group && upd.updates.blood_group) {
        target.blood_group = upd.updates.blood_group;
      }
      if (!target.address && upd.updates.address) target.address = upd.updates.address;
      if (!target.city && upd.updates.city) target.city = upd.updates.city;
      if (!target.emergency_contact_name && upd.updates.emergency_contact_name) {
        target.emergency_contact_name = upd.updates.emergency_contact_name;
      }
      if (!target.emergency_contact_phone && upd.updates.emergency_contact_phone) {
        target.emergency_contact_phone = upd.updates.emergency_contact_phone;
      }
      if (upd.updates.notes) {
        target.notes = target.notes
          ? `${target.notes}\n${upd.updates.notes}`
          : upd.updates.notes;
      }
      target.updated_at = new Date().toISOString();
    }

    if (params.importedMembers.length > 0 || params.updatedMembers.length > 0) {
      this.logActivity({
        business_id: this.state.currentBusinessId,
        user_name: "Business Admin",
        entity_type: "import",
        entity_id: params.jobId,
        action: "Members Imported",
        description: `Imported ${params.importedMembers.length} new member(s) and updated ${params.updatedMembers.length} existing profile(s) from "${params.fileName}"`,
      });
    }

    this.saveState();
  }

  /**
   * Non-destructively merges server-validated imported leads into client state.
   * Preserves existing lead status, follow-up dates, and prior notes on updates.
   */
  public applyImportedLeads(params: {
    jobId: string;
    fileName: string;
    importedLeads: Lead[];
    updatedLeads: Array<{ id: string; updates: Partial<Lead> }>;
  }) {
    const existingIds = new Set(this.state.leads.map((l) => l.id));

    for (const l of params.importedLeads) {
      if (!existingIds.has(l.id)) {
        this.state.leads.unshift(l);
        existingIds.add(l.id);
      }
    }

    for (const upd of params.updatedLeads) {
      const target = this.state.leads.find((l) => l.id === upd.id);
      if (!target) continue;
      if (!target.email && upd.updates.email) target.email = upd.updates.email;
      if (!target.interested_service && upd.updates.interested_service) {
        target.interested_service = upd.updates.interested_service;
      }
      if (!target.interested_plan_id && upd.updates.interested_plan_id) {
        target.interested_plan_id = upd.updates.interested_plan_id;
      }
      if (!target.next_followup_date && upd.updates.next_followup_date) {
        target.next_followup_date = upd.updates.next_followup_date;
      }
      if (upd.updates.notes) {
        target.notes = target.notes
          ? `${target.notes}\n${upd.updates.notes}`
          : upd.updates.notes;
      }
    }

    if (params.importedLeads.length > 0 || params.updatedLeads.length > 0) {
      this.logActivity({
        business_id: this.state.currentBusinessId,
        user_name: "Business Admin",
        entity_type: "import",
        entity_id: params.jobId,
        action: "Leads Imported",
        description: `Imported ${params.importedLeads.length} new lead(s) and updated ${params.updatedLeads.length} existing lead(s) from "${params.fileName}"`,
      });
    }

    this.saveState();
  }

  /**
   * Append-only sync for Controlled Historical Member Payments (`data_source = 'import'`).
   * Never overwrites or modifies existing confirmed payments.
   */
  public applyImportedHistoricalPayments(params: {
    jobId: string;
    fileName: string;
    importedPayments: MemberPayment[];
  }) {
    const existingIds = new Set(this.state.payments.map((p) => p.id));
    let added = 0;
    for (const p of params.importedPayments) {
      if (!existingIds.has(p.id)) {
        this.state.payments.unshift({ ...p, data_source: "import" });
        existingIds.add(p.id);
        added += 1;
      }
    }
    if (added > 0) {
      this.logActivity({
        business_id: this.state.currentBusinessId,
        user_name: "Business Admin",
        entity_type: "import",
        entity_id: params.jobId,
        action: "Historical Payments Imported",
        description: `Imported ${added} historical payment record(s) from "${params.fileName}" (marked Imported Historical).`,
      });
    }
    this.saveState();
  }

  public updateBusinessSettings(businessId: string, updates: Partial<Business>) {
    const biz = this.state.businesses.find((b) => b.id === businessId);
    if (biz) {
      Object.assign(biz, updates);
      this.saveState();
    }
  }

  public addMembershipPlan(plan: Omit<MembershipPlan, "id" | "business_id" | "created_at">) {
    const newPlan: MembershipPlan = {
      ...plan,
      id: "plan-" + Date.now(),
      business_id: this.state.currentBusinessId,
      created_at: new Date().toISOString(),
    };
    this.state.membershipPlans.push(newPlan);
    this.logActivity({
      business_id: this.state.currentBusinessId,
      user_name: "Business Admin",
      entity_type: "business",
      entity_id: newPlan.id,
      action: "Membership Plan Created",
      description: `Created plan ${newPlan.name} (₹${newPlan.price} / ${newPlan.duration_days}d)`,
    });
    this.saveState();
  }

  public updateMembershipPlan(
    planId: string,
    updates: Partial<Omit<MembershipPlan, "id" | "business_id" | "created_at">>
  ) {
    const plan = this.state.membershipPlans.find((p) => p.id === planId);
    if (!plan) return;
    Object.assign(plan, updates);
    this.logActivity({
      business_id: plan.business_id,
      user_name: "Business Admin",
      entity_type: "business",
      entity_id: plan.id,
      action: updates.is_active === false ? "Membership Plan Archived" : "Membership Plan Updated",
      description: `Updated plan ${plan.name} (₹${plan.price} / ${plan.duration_days}d)`,
    });
    this.saveState();
  }

  public addSaaSPlan(plan: Omit<SaaSPlan, "id">) {
    this.state.saasPlans.push({ ...plan, id: "saas-plan-" + Date.now() });
    this.saveState();
  }

  public updateSaaSPlan(planId: string, updates: Partial<Omit<SaaSPlan, "id">>) {
    const plan = this.state.saasPlans.find((item) => item.id === planId);
    if (plan) {
      Object.assign(plan, updates);
      this.saveState();
    }
  }

  public updateTemplate(templateId: string, content: string) {
    const tmpl = this.state.templates.find((t) => t.id === templateId);
    if (tmpl) {
      tmpl.content = content;
      this.saveState();
    }
  }

  public logActivity(log: Omit<ActivityLog, "id" | "created_at">, persist = false) {
    this.state.logs.unshift({
      ...log,
      id: "log-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
      created_at: new Date().toISOString(),
    });
    // Keep max 200 logs
    if (this.state.logs.length > 200) {
      this.state.logs.pop();
    }
    if (persist) {
      this.saveState();
    }
  }

  // Super Admin Platform Operations
  public addBusiness(params: {
    name: string;
    category: Business["category"];
    phone: string;
    email: string;
    address: string;
    upiId: string;
    upiName: string;
    planId: string;
  }): Business {
    const newId = "biz-" + Date.now();
    const saasPlan = this.state.saasPlans.find((p) => p.id === params.planId) || this.state.saasPlans[0];

    const today = new Date();
    const endDate = new Date(today);
    endDate.setDate(endDate.getDate() + 30);

    const newBiz: Business = {
      id: newId,
      name: params.name,
      category: params.category,
      phone: params.phone,
      email: params.email,
      address: params.address,
      upi_id: params.upiId,
      upi_name: params.upiName,
      status: "active",
      currency: "INR",
      created_at: new Date().toISOString(),
      current_plan_name: saasPlan.name,
      subscription_end_date: endDate.toISOString().split("T")[0],
      total_members_count: 0,
    };

    this.state.businesses.unshift(newBiz);

    // Add initial default template for this business
    this.state.templates.push({
      id: "tmpl-" + Date.now(),
      business_id: newId,
      template_key: "renewal_reminder",
      title: "Renewal Reminder",
      content:
        "Hello {member_name}, your {plan_name} at {business_name} expires on {expiry_date}. Please renew to keep enjoying access. Pay via UPI: {upi_id}",
      is_default: true,
    });

    this.logActivity({
      business_id: newId,
      user_name: "Super Admin",
      entity_type: "business",
      entity_id: newId,
      action: "Business Onboarded",
      description: `Registered new business ${params.name} on ${saasPlan.name}`,
    });

    this.saveState();
    return newBiz;
  }

  public toggleBusinessStatus(businessId: string, status: Business["status"]) {
    const biz = this.state.businesses.find((b) => b.id === businessId);
    if (biz) {
      biz.status = status;
      this.logActivity({
        business_id: businessId,
        user_name: "Super Admin",
        entity_type: "business",
        entity_id: businessId,
        action: `Status Changed to ${status.toUpperCase()}`,
        description: `Super Admin set status of ${biz.name} to ${status}`,
      });
      this.saveState();
    }
  }

  public recordSaaSPayment(params: {
    businessId: string;
    amount: number;
    paymentMethod: "upi" | "bank_transfer" | "razorpay" | "cash";
    referenceNo: string;
  }): SaaSPayment {
    const biz = this.state.businesses.find((b) => b.id === params.businessId);
    if (!biz) throw new Error("Business not found");

    const payment: SaaSPayment = {
      id: "saas-pay-" + Date.now(),
      subscription_id: "sub-" + biz.id,
      business_id: biz.id,
      business_name: biz.name,
      amount: params.amount,
      payment_method: params.paymentMethod,
      reference_no: params.referenceNo || `SAAS-REF-${Date.now().toString().slice(-6)}`,
      invoice_number: `INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
      status: "completed",
      paid_at: new Date().toISOString(),
    };

    // Extend subscription by 30 days
    const currentEnd = biz.subscription_end_date ? new Date(biz.subscription_end_date) : new Date();
    const newEnd = new Date(Math.max(currentEnd.getTime(), Date.now()));
    newEnd.setDate(newEnd.getDate() + 30);
    biz.subscription_end_date = newEnd.toISOString().split("T")[0];
    biz.status = "active";

    this.state.saasPayments.unshift(payment);

    this.logActivity({
      business_id: biz.id,
      user_name: "Super Admin",
      entity_type: "saas",
      entity_id: payment.id,
      action: "SaaS Subscription Payment Recorded",
      description: `Collected ${params.amount} from ${biz.name}. Extended till ${biz.subscription_end_date}`,
    });

    this.saveState();
    return payment;
  }
}

// Singleton instance
export const store = new DataStore();
