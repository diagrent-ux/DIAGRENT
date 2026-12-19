-- DIAGRENT: wyłączenie bezpośredniego, publicznego RPC do sprawdzania kuponów.
-- Walidacja jest obsługiwana przez Edge Function validate-coupon z Turnstile i limitem prób.
BEGIN;
REVOKE ALL ON FUNCTION public.validate_rental_coupon(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.validate_rental_coupon(text) FROM anon, authenticated;
COMMIT;
