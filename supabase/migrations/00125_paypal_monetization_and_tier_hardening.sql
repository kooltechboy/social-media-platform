-- Migration 00125: PayPal Monetization & Tier Hardening
-- Closes client-side subscription mutation RLS policies, protects privileged creator_accounts columns,
-- adds payment_intents.tier_id/metadata, adds creator_subscription_plans.paypal_product_id,
-- widens public.subscriptions.tier safely, enforces paypal_subscription_id uniqueness,
-- and re-asserts canonical PayPal Plan IDs in monetization_tier_configs.

-- 1. Lock down client write RLS on subscription tables (service-role / server handlers only)

-- 1.1 commercial_subscriptions: keep SELECT-only for subscriber + admins
DROP POLICY IF EXISTS "Subscriber manage subscription" ON public.commercial_subscriptions;
DROP POLICY IF EXISTS "Subscriber read subscription" ON public.commercial_subscriptions;
CREATE POLICY "Subscriber read subscription" ON public.commercial_subscriptions
    FOR SELECT USING (
        auth.uid() = subscriber_id
        OR EXISTS (
            SELECT 1 FROM public.accounts
            WHERE (profile_id = auth.uid() OR id = auth.uid())
              AND role IN ('admin', 'super_admin', 'superadmin', 'management', 'finance')
        )
    );

-- 1.2 subscriptions: keep SELECT-only for subscriber, creator, + admins
DROP POLICY IF EXISTS "Subscribers create own subscription" ON public.subscriptions;
DROP POLICY IF EXISTS "Subscribers cancel own subscription" ON public.subscriptions;
DROP POLICY IF EXISTS "Participants read subscriptions" ON public.subscriptions;
CREATE POLICY "Participants read subscriptions" ON public.subscriptions
    FOR SELECT USING (
        subscriber_id = auth.uid()
        OR EXISTS (
            SELECT 1 FROM public.creator_accounts ca
            WHERE ca.id = creator_account_id AND ca.profile_id = auth.uid()
        )
        OR EXISTS (
            SELECT 1 FROM public.accounts
            WHERE (profile_id = auth.uid() OR id = auth.uid())
              AND role IN ('admin', 'super_admin', 'superadmin', 'management', 'finance')
        )
    );

-- 1.3 business_subscriptions: keep SELECT-only for business owner + admins
DROP POLICY IF EXISTS "Business owners insert subscription" ON public.business_subscriptions;
DROP POLICY IF EXISTS "Business owners update subscription" ON public.business_subscriptions;
DROP POLICY IF EXISTS "Business owners read subscription" ON public.business_subscriptions;
CREATE POLICY "Business owners read subscription" ON public.business_subscriptions
    FOR SELECT USING (
        EXISTS (
            SELECT 1 FROM public.businesses
            WHERE id = business_subscriptions.business_id AND owner_id = auth.uid()
        )
        OR EXISTS (
            SELECT 1 FROM public.accounts
            WHERE (profile_id = auth.uid() OR id = auth.uid())
              AND role IN ('admin', 'super_admin', 'superadmin', 'management', 'finance')
        )
    );

-- 2. Protect privileged columns on public.creator_accounts from direct client inserts/updates
CREATE OR REPLACE FUNCTION public.protect_creator_account_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_is_admin BOOLEAN := false;
BEGIN
    IF auth.role() = 'service_role' OR current_user IN ('postgres', 'supabase_admin', 'service_role') THEN
        RETURN NEW;
    END IF;

    IF auth.uid() IS NOT NULL THEN
        SELECT EXISTS (
            SELECT 1 FROM public.accounts
            WHERE (profile_id = auth.uid() OR id = auth.uid())
              AND role IN ('admin', 'super_admin', 'superadmin', 'management', 'finance')
        ) INTO v_is_admin;
    END IF;

    IF v_is_admin THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.is_verified IS TRUE
           OR NEW.kyc_status IS DISTINCT FROM 'unverified'
           OR NEW.payout_threshold_minor IS DISTINCT FROM 5000 THEN
            RAISE EXCEPTION 'Privileged creator_accounts columns (is_verified, kyc_status, payout_threshold_minor) cannot be set directly by client callers';
        END IF;
    ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.is_verified IS DISTINCT FROM NEW.is_verified
           OR OLD.kyc_status IS DISTINCT FROM NEW.kyc_status
           OR OLD.payout_threshold_minor IS DISTINCT FROM NEW.payout_threshold_minor THEN
            RAISE EXCEPTION 'Privileged creator_accounts columns (is_verified, kyc_status, payout_threshold_minor) cannot be modified directly by client callers';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_creator_account_privileged_columns ON public.creator_accounts;
CREATE TRIGGER trg_protect_creator_account_privileged_columns
    BEFORE INSERT OR UPDATE ON public.creator_accounts
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_creator_account_privileged_columns();

-- 3. Extend payment_intents & creator_subscription_plans & subscriptions schema
ALTER TABLE public.payment_intents
    ADD COLUMN IF NOT EXISTS tier_id VARCHAR(60),
    ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.creator_subscription_plans
    ADD COLUMN IF NOT EXISTS paypal_product_id TEXT;

ALTER TABLE public.subscriptions
    ALTER COLUMN tier TYPE VARCHAR(80);

ALTER TABLE public.subscriptions
    DROP CONSTRAINT IF EXISTS subscriptions_tier_check;

ALTER TABLE public.subscriptions
    ADD CONSTRAINT subscriptions_tier_check
    CHECK (char_length(btrim(tier)) > 0);

ALTER TABLE public.subscriptions
    DROP CONSTRAINT IF EXISTS subscriptions_billing_source_check;

ALTER TABLE public.subscriptions
    ADD CONSTRAINT subscriptions_billing_source_check
    CHECK (billing_source IN ('user_wallet', 'stripe', 'paypal', 'apple_iap', 'google_play', 'card'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_subscriptions_paypal_sub_id
    ON public.subscriptions(paypal_subscription_id)
    WHERE paypal_subscription_id IS NOT NULL;

-- 4. Re-assert canonical PayPal Plan IDs in monetization_tier_configs (aligned with 00084)
UPDATE public.monetization_tier_configs
SET paypal_plan_id = 'P-24422210GR093024NNKUOD7I', updated_at = now()
WHERE id = 'user_premium';

UPDATE public.monetization_tier_configs
SET paypal_plan_id = 'P-5V708726CT8509016NKUOD7Q', updated_at = now()
WHERE id = 'creator_plus';

UPDATE public.monetization_tier_configs
SET paypal_plan_id = 'P-66G91342833329842NKUOD7Q', updated_at = now()
WHERE id = 'creator_pro';

UPDATE public.monetization_tier_configs
SET paypal_plan_id = 'P-8HW87778RJ695940XNKUOD7Y', updated_at = now()
WHERE id = 'seller_pro';

UPDATE public.monetization_tier_configs
SET paypal_plan_id = 'P-21X48782YF5114038NKUOD7Y', updated_at = now()
WHERE id = 'business_plus';
