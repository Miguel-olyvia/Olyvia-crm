-- 9/12: «Importar uma obra já vendida» anexa as plantas da Mudelar ao negócio, e elas vêm em PowerPoint (.pptx).
-- A validate-upload já aceita os ficheiros Office em zip (assinatura «zip-office»); só a lista de tipos dos buckets os recusava.
-- Junta o tipo do PowerPoint aos buckets documents e documents-quarantine (sem repetir, se já lá estiver).
update storage.buckets
   set allowed_mime_types = array_append(allowed_mime_types, 'application/vnd.openxmlformats-officedocument.presentationml.presentation')
 where id in ('documents', 'documents-quarantine')
   and allowed_mime_types is not null
   and not ('application/vnd.openxmlformats-officedocument.presentationml.presentation' = any (allowed_mime_types));
