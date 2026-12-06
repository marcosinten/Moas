-- Nombre de usuario de WhatsApp de quien voto: sirve para reconocer a integrantes que registraron su @usuario en vez del numero.
ALTER TABLE poll_votes ADD COLUMN voter_username TEXT CHECK(voter_username IS NULL OR char_length(voter_username)<=60);
