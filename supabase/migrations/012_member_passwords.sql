-- Member-created passwords for UNVI memory access.
-- Existing private recovery-key hashes are retained; old members can add a
-- password later from My Memories without changing or losing their current key.
ALTER TABLE public.participants
  ADD COLUMN IF NOT EXISTS manage_password_hash text;

COMMENT ON COLUMN public.participants.manage_password_hash IS
  'PBKDF2-HMAC-SHA256 password verifier. Never store plaintext member passwords.';
