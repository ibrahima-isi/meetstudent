package com.bowe.meetstudent.integration.controllers;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@EnabledIfEnvironmentVariable(named = "MIGRATION_PG_URL", matches = ".+")
class EntityImageMigrationPostgresIntegrationTests {
    private final String url = System.getenv("MIGRATION_PG_URL");
    private final String user = System.getenv().getOrDefault("MIGRATION_PG_USER", "postgres");
    private final String password = System.getenv().getOrDefault("MIGRATION_PG_PASSWORD", "postgres");

    private Flyway migrations(String target) {
        return Flyway.configure().dataSource(url, user, password).locations("filesystem:src/main/resources/db/migration")
                .cleanDisabled(false).target(target).load();
    }

    @BeforeEach
    void prepare() {
        ExpertApprovalMigrationPostgresIntegrationTests.requireThrowawayDatabase(url);
        migrations("38").clean();
        migrations("38").migrate();
    }

    @Test
    void v39AllowsMissingImagesButRejectsReuseInEachImageColumn() throws Exception {
        migrations("39").migrate();
        try (var connection = DriverManager.getConnection(url, user, password); var st = connection.createStatement()) {
            for (var slot : List.of("schools(logo_media_id)", "schools(cover_media_id)",
                    "programs(photo_media_id)", "courses(photo_media_id)")) {
                var insert = "insert into " + slot + " values ";
                st.executeUpdate(insert + "(null), (null)");
                var media = st.executeQuery("insert into media(storage_key, category, visibility) "
                        + "values ('test.png', 'SCHOOL_LOGO', 'PUBLIC') returning id");
                media.next();
                var attach = insert + "(" + media.getInt(1) + ")";
                st.executeUpdate(attach);
                assertThatThrownBy(() -> st.executeUpdate(attach)).as(slot)
                        .isInstanceOfSatisfying(SQLException.class, ex -> assertThat(ex.getSQLState()).isEqualTo("23505"));
            }
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"schools(logo_media_id)", "schools(cover_media_id)",
            "programs(photo_media_id)", "courses(photo_media_id)"})
    void v39ReportsTheSharedMediaAndLeavesBothReferencesIntact(String otherSlot) throws Exception {
        try (var connection = DriverManager.getConnection(url, user, password); var st = connection.createStatement()) {
            st.executeUpdate("insert into media(id, storage_key, category, visibility) "
                    + "values (12345, 'shared.png', 'SCHOOL_LOGO', 'PUBLIC')");
            st.executeUpdate("insert into schools(logo_media_id) values (12345)");
            st.executeUpdate("insert into " + otherSlot + " values (12345)");

            assertThatThrownBy(() -> migrations("39").migrate())
                    .hasStackTraceContaining("Duplicate entity image media_id=12345");

            var rows = st.executeQuery("""
                    select count(*) from (
                        select logo_media_id from schools union all select cover_media_id from schools
                        union all select photo_media_id from programs union all select photo_media_id from courses
                    ) images where logo_media_id = 12345
                    """);
            rows.next();
            assertThat(rows.getInt(1)).isEqualTo(2);
        }
    }
}
