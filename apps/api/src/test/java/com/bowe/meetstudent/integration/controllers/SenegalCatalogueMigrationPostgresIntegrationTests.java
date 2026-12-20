package com.bowe.meetstudent.integration.controllers;

import com.bowe.meetstudent.repositories.RecognitionRepository.Decision;
import com.bowe.meetstudent.repositories.RecognitionRepository;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.simple.JdbcClient;

import java.sql.DriverManager;
import java.sql.Statement;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

class SenegalCatalogueMigrationPostgresIntegrationTests {

    @Test
    void importsOfficialCatalogueIntoAnExistingDatabase() throws Exception {
        var url = System.getenv("MIGRATION_PG_URL");
        assumeTrue(url != null && !url.isBlank(), "MIGRATION_PG_URL not set");
        ExpertApprovalMigrationPostgresIntegrationTests.requireThrowawayDatabase(url);
        var user = System.getenv().getOrDefault("MIGRATION_PG_USER", "postgres");
        var password = System.getenv().getOrDefault("MIGRATION_PG_PASSWORD", "postgres");
        var location = "filesystem:src/main/resources/db/migration";
        Flyway.configure().dataSource(url, user, password).locations(location).cleanDisabled(false).load().clean();
        Flyway.configure().dataSource(url, user, password).locations(location).target("37").load().migrate();

        try (var connection = DriverManager.getConnection(url, user, password); var statement = connection.createStatement()) {
            statement.executeUpdate("""
                    insert into schools (code, name, country, city)
                    values ('UGB', 'Université Gaston Berger de Saint-Louis', 'Sénégal', 'Saint-Louis');
                    insert into programs (school_id, name, description, level)
                    select id, 'Licence Communication', 'Description éditoriale', 'LICENCE'
                    from schools where code = 'UGB'
                    """);
        }

        var flyway = Flyway.configure().dataSource(url, user, password).locations(location).target("43").load();
        flyway.migrate();
        assertThat(flyway.migrate().migrationsExecuted).isZero();

        try (var connection = DriverManager.getConnection(url, user, password); var statement = connection.createStatement()) {
            assertThat(count(statement, "select count(*) from schools where source_url is not null")).isEqualTo(99);
            assertThat(count(statement, "select count(*) from programs where source_url is not null")).isEqualTo(1222);
            assertThat(count(statement, "select count(*) from schools where campusen_id is not null")).isEqualTo(94);
            assertThat(count(statement, "select count(*) from programs where campusen_id is not null")).isEqualTo(1171);
            assertThat(count(statement, "select count(*) from schools where campusen_id = 2 and code = 'UGB' and city = 'Saint-Louis'")).isEqualTo(1);
            assertThat(count(statement, """
                    select count(*) from programs p join schools s on p.school_id = s.id
                    where p.campusen_id = 1331 and s.campusen_id = 2 and p.description = 'Description éditoriale'
                    """)).isEqualTo(1);
            assertThat(count(statement, "select count(*) from courses where source_url like 'https://www.ugb.sn/%'")).isEqualTo(274);
            assertThat(count(statement, """
                    select count(*) from courses c join programs p on c.program_id = p.id
                    where p.campusen_id = 1331
                      and c.name = 'Théories des sciences de l’information et de la communication'
                      and c.source_url like '%CRAC-Maquette-Licence-COM.pdf#page=1'
                    """)).isEqualTo(1);
            assertThat(count(statement, "select count(*) from program_accreditations where source_url is not null")).isEqualTo(41);
            assertThat(count(statement, """
                    select count(distinct a.code) from program_accreditations pa
                    join accreditations a on a.id = pa.accreditation_id
                    where pa.source_url is not null and pa.starts between 2022 and 2026 and pa.ends = pa.starts + 5
                    """)).isEqualTo(2);
            assertThat(count(statement, """
                    select count(*) from school_tags st join tags t on st.tag_id = t.id
                    where t.name = 'Habilitation MESRI documentée'
                    """)).isEqualTo(10);
            assertThat(count(statement, """
                    select count(*) from school_habilitations h join schools s on s.id = h.school_id
                    where s.campusen_id = 12 and h.reference = 'RepSEN/Ensup-priv/HA/010-2017'
                    """)).isEqualTo(1);
            statement.executeUpdate("update program_accreditations set starts=2019 where source_reference='6176'");
            statement.executeUpdate("update schools set name='Renamed school' where campusen_id=12");
        }

        var latest = Flyway.configure().dataSource(url, user, password).locations(location).load();
        latest.migrate();
        assertThat(latest.migrate().migrationsExecuted).isZero();
        try (var connection = DriverManager.getConnection(url, user, password); var statement = connection.createStatement()) {
            assertThat(count(statement, """
                    select count(*) from programs p join schools s on s.id = p.school_id
                    where p.source_reference = 'I006F013' and s.campusen_id = 6
                      and p.name ilike '%gestion immobilière%' and p.source_url like 'https://orientation.campusen.sn/%'
                    """)).isEqualTo(1);
            assertThat(count(statement, "select count(*) from programs where campusen_id in (3278, 3359) and verified_name is not null")).isEqualTo(2);
            assertThat(count(statement, "select count(*) from schools where campusen_id=12 and verified_name is null")).isOne();
            assertThat(count(statement, "select count(*) from programs where source_url like 'https://admission.urdfs.sn/%'")).isEqualTo(5);
            assertThat(count(statement, "select count(*) from programs where source_url like 'https://www.sencampus.com/formations/%'")).isPositive();
            assertThat(count(statement, "select count(*) from schools where name ilike '%Marrakech%'")).isZero();
            assertThat(count(statement, """
                    select count(*) from school_habilitation_programs hp join programs p on p.id=hp.program_id
                    where hp.school_id <> p.school_id
                    """)).isZero();
            assertThat(count(statement, "select count(*) from program_accreditations where source_reference='4211' and ends is null")).isOne();
            assertThat(count(statement, "select count(*) from program_accreditations where source_reference='6176' and starts=2019")).isOne();
            assertThat(count(statement, """
                    select count(*) from program_decisions d join programs p on p.id=d.program_id
                    where p.name='Licence de Sociologie' and d.authority='ANAQ'
                      and d.reference in ('3862','6224') and d.ends_year is null
                    """)).isEqualTo(2);
            assertThat(count(statement, """
                    select count(*) from program_decisions a join program_decisions b on a.program_id=b.program_id
                    where a.reference='3755' and not a.refused and b.reference='7128' and b.refused
                    """)).isOne();
            var evidence = JdbcClient.create(latest.getConfiguration().getDataSource());
            var doctorate = count(statement, "select program_id from program_decisions where reference='7394' and authority='ANAQ'");
            assertThat(evidence.sql(RecognitionRepository.PROGRAM_DECISIONS).param("id", doctorate)
                    .query(Decision.class).list()).filteredOn(d -> d.authority().equals("ANAQ-Sup"))
                    .extracting(Decision::reference).contains("7279", "7394");
            assertThat(count(statement, "select count(*) from program_accreditations where source_reference='7394' and ends is null")).isOne();
            var programId = count(statement, """
                    select p.id from programs p join schools s on s.id=p.school_id
                    where s.campusen_id=40 and p.name='Licence Banque Assurance Finance'
                    """);
            assertThat(evidence.sql(RecognitionRepository.PROGRAM_DECISIONS).param("id", programId)
                    .query(Decision.class).list()).extracting(Decision::authority)
                    .contains("MESRI", "ANAQ-Sup", "CAMES");
            assertThat(evidence.sql(RecognitionRepository.SCHOOL_DECISIONS)
                    .param("id", count(statement, "select id from schools where campusen_id=12"))
                    .query(Decision.class).list()).isEmpty();
            assertThat(count(statement, "select count(*) from schools where source_url is not null")).isGreaterThan(99);
            assertThat(count(statement, "select count(*) from program_accreditations where source_url is not null")).isGreaterThan(41);
            assertThat(count(statement, "select count(*) from school_habilitation_programs")).isPositive();
            assertThat(count(statement, "select count(*) from school_habilitations where kind='EXTENSION' and ends_year is null")).isPositive();
            assertThat(count(statement, "select count(*) from school_habilitations where kind='PROVISIONAL_APPROVAL'")).isPositive();
        }
    }

    private static int count(Statement statement, String query) throws Exception {
        try (var rows = statement.executeQuery(query)) {
            assertThat(rows.next()).isTrue();
            return rows.getInt(1);
        }
    }
}
