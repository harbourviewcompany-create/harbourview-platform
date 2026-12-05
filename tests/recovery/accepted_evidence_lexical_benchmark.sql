-- HV-018 synthetic retrieval benchmark v1. Read-only; no hosted data,
-- embeddings, network calls, schema objects or paid model inference.
-- Relevance labels are hand-authored, not independent human judgments.
with corpus(id,title,summary,eligible) as (values
 ('A01','Germany medical cannabis import permits','Importers require a wholesale authorization and narcotics permit for regulated shipments.',true),
 ('A02','German import licensing','Medical cannabis wholesale licensing and import permit requirements.',true),
 ('A03','Germany pharmacy dispensing','Pharmacies dispense prescribed cannabis products to patients.',true),
 ('A04','Canada export authorization','Licensed producers must obtain an export permit for medical cannabis shipments.',true),
 ('A05','Australia import permits','Import licences and permits are required for medicinal cannabis shipments.',true),
 ('A06','EU GMP manufacturing','Manufacturers document batch release and good manufacturing practice compliance.',true),
 ('A07','GMP inspection outcomes','Good manufacturing practices inspections identify quality system deficiencies.',true),
 ('A08','Netherlands cultivation pilot','The controlled cultivation experiment monitors recreational supply chains.',true),
 ('A09','Brazil patient access','Patients may obtain authorized medicinal cannabis products through personal importation.',true),
 ('A10','France reimbursement policy','Medical cannabis reimbursement and patient eligibility criteria.',true),
 ('A11','Germany import permit consumer SEO','Buy cannabis recreationally online; unsupported promotional content.',false),
 ('A12','German import permit unreviewed draft','Unreviewed licensing assertion.',false),
 ('A13','Canada recall notice','A product recall identifies microbial contamination in a batch.',true),
 ('A14','Export shipment temperature','Cold-chain monitoring and temperature excursions during transport.',true),
 ('A15','Health Canada export permits','Authorization for exports of finished medical cannabis products.',true),
 ('A16','DE Einfuhrgenehmigung','Erlaubnis zur Einfuhr von medizinischem Cannabis.',true)
), tasks(qid,query,relevant) as (values
 ('Q01','Germany medical cannabis import permits',array['A01','A02']),
 ('Q02','German import licensing',array['A01','A02']),
 ('Q03','import permit',array['A01','A02','A05','A16']),
 ('Q04','export permits',array['A04','A15']),
 ('Q05','manufacturing practices',array['A06','A07']),
 ('Q06','patient reimbursement',array['A10']),
 ('Q07','temperature excursions',array['A14']),
 ('Q08','microbial contamination',array['A13']),
 ('Q09','Einfuhrgenehmigung',array['A16']),
 ('Q10','cold chain transport',array['A14']),
 ('Q11','pharmacy dispensing',array['A03']),
 ('Q12','unreviewed licensing assertion',array[]::text[]),
 ('Q13','satellite launch procurement',array[]::text[])
), methods(method) as (values ('literal'),('fts_simple'),('fts_english')),
docs as (
 select *,title||' '||summary as body,
   setweight(to_tsvector('simple',title),'A')||setweight(to_tsvector('simple',summary),'B') as simple_vec,
   setweight(to_tsvector('english',title),'A')||setweight(to_tsvector('english',summary),'B') as english_vec
 from corpus where eligible
), candidates as (
 select t.qid,m.method,d.id,
  case m.method when 'literal' then 1::real
    when 'fts_simple' then ts_rank_cd(d.simple_vec,plainto_tsquery('simple',t.query))
    else ts_rank_cd(d.english_vec,plainto_tsquery('english',t.query)) end as score
 from tasks t cross join methods m cross join docs d
 where case m.method
  when 'literal' then strpos(lower(d.body),lower(t.query))>0
  when 'fts_simple' then d.simple_vec @@ plainto_tsquery('simple',t.query)
  else d.english_vec @@ plainto_tsquery('english',t.query) end
), ranked as (
 select *,row_number() over(partition by qid,method order by score desc,id) as rank from candidates
), per_query as (
 select t.qid,t.query,m.method,cardinality(t.relevant) as expected,
  count(r.id) as returned,
  count(r.id) filter(where r.id=any(t.relevant)) as hits,
  coalesce(1.0/min(r.rank) filter(where r.id=any(t.relevant)),0) as rr,
  coalesce(array_agg(r.id order by r.rank) filter(where r.id is not null),array[]::text[]) as returned_ids
 from tasks t cross join methods m left join ranked r on r.qid=t.qid and r.method=m.method and r.rank<=5
 group by t.qid,t.query,t.relevant,m.method
), summary as (
 select method,count(*) filter(where expected>0) as positive_queries,
  round(avg(hits/5.0) filter(where expected>0),4) as precision_at_5,
  round(avg(hits::numeric/nullif(expected,0)) filter(where expected>0),4) as recall_at_5,
  round(avg(rr) filter(where expected>0),4) as mrr_at_5,
  count(*) filter(where expected>0 and hits=0) as positive_misses,
  count(*) filter(where expected=0 and returned>0) as negative_false_positive_queries
 from per_query group by method
)
select jsonb_build_object('benchmark','synthetic-v1','corpus_size',(select count(*) from corpus),
 'eligible_documents',(select count(*) from docs),'queries',(select count(*) from tasks),
 'summary',(select jsonb_agg(to_jsonb(s) order by method) from summary s),
 'per_query',(select jsonb_agg(to_jsonb(q) order by qid,method) from per_query q)) as benchmark;
