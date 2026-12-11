-- Additive migration: Per-business Brand Theme Customisation
-- Non-destructive: adds brand_theme jsonb column with WAIKORA Purple default.

ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS brand_theme jsonb NOT NULL DEFAULT '{
    "preset": "waikora-purple",
    "primary": "#581C87",
    "primaryHover": "#3B0764",
    "secondary": "#9333EA",
    "accent": "#A855F7",
    "sidebar": "#241238",
    "mode": "default"
  }'::jsonb;

COMMENT ON COLUMN public.businesses.brand_theme IS
  'Per-business accent and sidebar theme configuration (validated #RRGGBB hex values; falls back to WAIKORA default).';
