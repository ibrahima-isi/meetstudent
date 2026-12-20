-- Hibernate create-drop in H2 has no Flyway schema for the public read-only catalogue fields.
RUNSCRIPT FROM 'classpath:recognition-schema.sql';
