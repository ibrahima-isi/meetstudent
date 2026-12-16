package com.bowe.meetstudent.integration;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.util.jar.JarFile;

import static org.assertj.core.api.Assertions.assertThat;

class ApiPackagingIntegrationTests {

    @Test
    void testProfileIsAvailableToTestsButExcludedFromTheExecutableJar() throws IOException {
        assertThat(getClass().getResource("/application-test.yml")).isNotNull();
        try (var jar = new JarFile("target/meetstudent.jar")) {
            assertThat(jar.getEntry("BOOT-INF/classes/application-prod.yml")).isNotNull();
            assertThat(jar.stream().filter(entry -> entry.getName().endsWith("application-test.yml"))).isEmpty();
        }
    }
}
