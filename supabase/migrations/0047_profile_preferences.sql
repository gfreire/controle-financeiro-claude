-- Preferências de interface por usuário, guardadas na conta (valem no celular e no computador).
-- Um jsonb só, e não uma coluna por preferência: a primeira é a ordem do menu (`navOrder`), a
-- próxima prevista são as ações rápidas do botão flutuante (`quickActions`), e cada nova
-- preferência de tela entra aqui sem migration. Não é dado financeiro nem é consultado por
-- filtro — é lido inteiro junto do perfil. A forma é validada no app (zod), não no banco.
-- `navOrder` guarda ids estáveis das telas (ex. "dashboard", "cards"); uma tela nova que ainda não
-- está na lista entra no fim, e um id que não existe mais é ignorado.
alter table public.profiles
  add column preferences jsonb not null default '{}'::jsonb;

alter table public.profiles
  add constraint profiles_preferences_object check (jsonb_typeof(preferences) = 'object');

-- `db push` não recarrega o schema cache do PostgREST (ver 0020).
notify pgrst, 'reload schema';
