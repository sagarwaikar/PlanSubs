-- ==============================================================================
-- MEMBERSHIP & RENEWAL MANAGER — PRODUCTION SUPABASE POSTGRESQL SCHEMA WITH RLS
-- ==============================================================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. BUSINESSES (Tenants)
CREATE TABLE IF NOT EXISTS businesses (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('gym', 'coaching', 'library', 'yoga', 'dance', 'sports', 'other')),
    phone TEXT NOT NULL,
    email TEXT,
    address TEXT,
    upi_id TEXT NOT NULL DEFAULT '',
    upi_name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'trial', 'past_due', 'suspended')),
    currency TEXT NOT NULL DEFAULT 'INR',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. USER PROFILES (Linked to auth.users)
CREATE TABLE IF NOT EXISTS profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    full_name TEXT NOT NULL,
    phone TEXT,
    role TEXT NOT NULL DEFAULT 'business_owner' CHECK (role IN ('super_admin', 'business_owner', 'business_staff')),
    business_id UUID REFERENCES businesses(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. SAAS SUBSCRIPTION PLANS (Super Admin Platform Level)
CREATE TABLE IF NOT EXISTS saas_plans (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    price NUMERIC(10, 2) NOT NULL,
    billing_cycle TEXT NOT NULL CHECK (billing_cycle IN ('monthly', 'annual')),
    max_members INT NOT NULL DEFAULT 500,
    max_staff INT NOT NULL DEFAULT 5,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. SAAS SUBSCRIPTIONS (Super Admin Platform Level)
CREATE TABLE IF NOT EXISTS saas_subscriptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    saas_plan_id UUID NOT NULL REFERENCES saas_plans(id),
    start_date DATE NOT NULL,
    current_period_end DATE NOT NULL,
    billing_amount NUMERIC(10, 2) NOT NULL,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'trialing', 'past_due', 'cancelled')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. SAAS PAYMENTS (Super Admin Platform Level - Business Owner -> Super Admin)
CREATE TABLE IF NOT EXISTS saas_payments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    subscription_id UUID NOT NULL REFERENCES saas_subscriptions(id) ON DELETE CASCADE,
    business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    amount NUMERIC(10, 2) NOT NULL,
    payment_method TEXT NOT NULL CHECK (payment_method IN ('upi', 'bank_transfer', 'razorpay', 'cash')),
    reference_no TEXT NOT NULL DEFAULT '',
    invoice_number TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'pending', 'failed')),
    paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. BUSINESS MEMBERSHIP PLANS (Configured by each Business)
CREATE TABLE IF NOT EXISTS membership_plans (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    duration_days INT NOT NULL,
    price NUMERIC(10, 2) NOT NULL,
    grace_period_days INT NOT NULL DEFAULT 3,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. MEMBERS
CREATE TABLE IF NOT EXISTS members (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    member_code TEXT NOT NULL,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT,
    gender TEXT CHECK (gender IN ('male', 'female', 'other')),
    date_of_birth DATE,
    join_date DATE NOT NULL DEFAULT CURRENT_DATE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expiring_soon', 'grace_period', 'expired', 'inactive')),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unique_business_member_code UNIQUE (business_id, member_code)
);

-- 8. MEMBERSHIPS (Non-destructive Membership Terms)
CREATE TABLE IF NOT EXISTS memberships (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    plan_id UUID NOT NULL REFERENCES membership_plans(id),
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    grace_until_date DATE NOT NULL,
    plan_fee NUMERIC(10, 2) NOT NULL,
    discount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    final_amount NUMERIC(10, 2) NOT NULL,
    paid_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    balance_amount NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'upcoming', 'expiring_soon', 'grace_period', 'expired', 'renewed')),
    renewed_into_id UUID REFERENCES memberships(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. MEMBER PAYMENTS (Customer -> Business)
CREATE TABLE IF NOT EXISTS member_payments (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    membership_id UUID NOT NULL REFERENCES memberships(id) ON DELETE CASCADE,
    member_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
    payment_mode TEXT NOT NULL CHECK (payment_mode IN ('cash', 'upi', 'manual', 'razorpay')),
    transaction_ref TEXT,
    status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'partial', 'refunded')),
    notes TEXT,
    paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. LEADS (Inquiry & Conversion Pipeline)
CREATE TABLE IF NOT EXISTS leads (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT,
    source TEXT NOT NULL DEFAULT 'walk_in' CHECK (source IN ('walk_in', 'instagram', 'referral', 'google', 'flyer', 'other')),
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'follow_up', 'trial', 'converted', 'dropped')),
    interested_plan_id UUID REFERENCES membership_plans(id) ON DELETE SET NULL,
    next_followup_date TIMESTAMPTZ,
    converted_member_id UUID REFERENCES members(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. MESSAGE TEMPLATES
CREATE TABLE IF NOT EXISTS message_templates (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    template_key TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    CONSTRAINT unique_business_template_key UNIQUE (business_id, template_key)
);

-- 12. ACTIVITY & AUDIT LOGS
CREATE TABLE IF NOT EXISTS activity_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    business_id UUID REFERENCES businesses(id) ON DELETE CASCADE,
    user_name TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id UUID NOT NULL,
    action TEXT NOT NULL,
    description TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ==============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ==============================================================================

ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE saas_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE membership_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE members ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE member_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;

-- Security helper functions
CREATE OR REPLACE FUNCTION get_current_business_id()
RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT business_id FROM profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION is_super_admin()
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT COALESCE((SELECT role = 'super_admin' FROM profiles WHERE id = auth.uid()), FALSE);
$$;

-- RLS: Businesses Table
CREATE POLICY businesses_policy ON businesses
  FOR ALL USING (
    is_super_admin() OR id = get_current_business_id()
  );

-- RLS: Profiles Table
CREATE POLICY profiles_policy ON profiles
  FOR ALL USING (
    is_super_admin() OR id = auth.uid() OR business_id = get_current_business_id()
  );

-- RLS: SaaS Tables (Super Admin only for management; Businesses can view their own sub)
CREATE POLICY saas_plans_read_policy ON saas_plans
  FOR SELECT USING (TRUE);

CREATE POLICY saas_subscriptions_policy ON saas_subscriptions
  FOR ALL USING (
    is_super_admin() OR business_id = get_current_business_id()
  );

CREATE POLICY saas_payments_policy ON saas_payments
  FOR ALL USING (
    is_super_admin() OR business_id = get_current_business_id()
  );

-- RLS: Business Operational Tables (Strict Tenant Segregation)
CREATE POLICY membership_plans_policy ON membership_plans
  FOR ALL USING (
    is_super_admin() OR business_id = get_current_business_id()
  );

CREATE POLICY members_policy ON members
  FOR ALL USING (
    is_super_admin() OR business_id = get_current_business_id()
  );

CREATE POLICY memberships_policy ON memberships
  FOR ALL USING (
    is_super_admin() OR business_id = get_current_business_id()
  );

CREATE POLICY member_payments_policy ON member_payments
  FOR ALL USING (
    is_super_admin() OR business_id = get_current_business_id()
  );

CREATE POLICY leads_policy ON leads
  FOR ALL USING (
    is_super_admin() OR business_id = get_current_business_id()
  );

CREATE POLICY message_templates_policy ON message_templates
  FOR ALL USING (
    is_super_admin() OR business_id = get_current_business_id()
  );

CREATE POLICY activity_logs_policy ON activity_logs
  FOR ALL USING (
    is_super_admin() OR business_id = get_current_business_id()
  );

-- Indexes for lightning fast queries
CREATE INDEX IF NOT EXISTS idx_members_business_status ON members(business_id, status);
CREATE INDEX IF NOT EXISTS idx_memberships_dates ON memberships(business_id, end_date, status);
CREATE INDEX IF NOT EXISTS idx_payments_membership ON member_payments(membership_id);
CREATE INDEX IF NOT EXISTS idx_leads_business_status ON leads(business_id, status);
CREATE INDEX IF NOT EXISTS idx_activity_business_date ON activity_logs(business_id, created_at DESC);
