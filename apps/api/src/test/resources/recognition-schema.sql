-- Hibernate creates only the editable model in H2. These read-only source fields come from Flyway in PostgreSQL.
alter table schools add source_url text;
alter table programs add source_url text;
alter table program_accreditations add source_url text;
alter table program_accreditations add source_reference text;
alter table program_accreditations add source_name text;
alter table schools add verified_name text;
alter table programs add verified_name text;
alter table programs add verified_school_id integer;
alter table programs add verified_level varchar(20);
create table program_decisions (
    program_id integer, authority text, reference text, issued_year integer, ends_year integer,
    refused boolean, source_url text, scope text, primary key (authority, reference)
);
create table school_habilitations (
    school_id integer, kind varchar, reference text, issued_year integer, ends_year integer, source_url text,
    scope text, programs_covered text, primary key (school_id, reference)
);
create table school_habilitation_programs (school_id integer, reference text, program_id integer);
