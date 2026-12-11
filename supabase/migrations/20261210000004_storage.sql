-- Bucket público con avatares / escenarios
insert into storage.buckets (id, name, public) values ('pixelband', 'pixelband', true)
on conflict (id) do update set public = true;
