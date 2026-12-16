package com.bowe.meetstudent.integration.controllers;

import com.bowe.meetstudent.TestDataUtil;
import com.bowe.meetstudent.entities.Course;
import com.bowe.meetstudent.entities.Media;
import com.bowe.meetstudent.entities.Program;
import com.bowe.meetstudent.entities.School;
import com.bowe.meetstudent.entities.enums.MediaCategory;
import com.bowe.meetstudent.repositories.MediaRepository;
import com.bowe.meetstudent.repositories.SchoolRepository;
import com.bowe.meetstudent.support.ResetStateExtension;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.util.FileSystemUtils;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@ExtendWith(ResetStateExtension.class)
class MediaReportIntegrationTests {

    private static final String REPORT = "/api/v1/admin/media/report";

    @TempDir
    static Path root;

    @DynamicPropertySource
    static void isolateStorage(DynamicPropertyRegistry properties) {
        properties.add("file.upload-dir", root::toString);
        properties.add("file.private-dir", () -> root.resolve("private").toString());
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired MediaRepository media;
    @Autowired SchoolRepository schools;

    @AfterEach
    void removeTestFiles() throws Exception {
        FileSystemUtils.deleteRecursively(root.resolve("public"));
        FileSystemUtils.deleteRecursively(root.resolve("private"));
    }

    @Test
    void onlyAdminsCanSeeWhichDocumentsAreMissing() throws Exception {
        var missing = row("private/missing.pdf", MediaCategory.DIPLOMA);
        var healthy = row("private/healthy.pdf", MediaCategory.CERTIFICATE);
        file(healthy.getStorageKey());

        mvc.perform(get(REPORT)).andExpect(status().isUnauthorized());
        mvc.perform(get(REPORT).with(TestDataUtil.mockUser("ROLE_STUDENT"))).andExpect(status().isForbidden());
        mvc.perform(get(REPORT).with(TestDataUtil.mockUser("ROLE_ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(1))
                .andExpect(jsonPath("$.content[0].mediaId").value(missing.getId()))
                .andExpect(jsonPath("$.content[0].issues[0]").value("MISSING_FILE"));
    }

    @Test
    void flagsOnlyUnsupportedPublicExtensionsAndUnattachedEntityImages() throws Exception {
        var school = School.builder().code("SCH")
                .logoMediaId(image("public/logo.png", MediaCategory.SCHOOL_LOGO))
                .coverMediaId(image("public/cover.JPG", MediaCategory.SCHOOL_COVER)).build();
        var program = Program.builder().code("PROG")
                .photoMediaId(image("public/program.jpeg", MediaCategory.PROGRAM_PHOTO)).build();
        program.addCourse(Course.builder().code("CRS")
                .photoMediaId(image("public/course.webp", MediaCategory.COURSE_PHOTO)).build());
        school.addProgram(program);
        schools.save(school);

        image("public/avatar.png", MediaCategory.USER_PHOTO);
        int pdf = image("public/legacy/photo.PDF", MediaCategory.USER_PHOTO);
        int unused = image("public/spare.png", MediaCategory.SCHOOL_LOGO);
        int both = image("public/legacy.mov", MediaCategory.PROGRAM_PHOTO);

        mvc.perform(get(REPORT).with(TestDataUtil.mockUser("ROLE_ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(3))
                .andExpect(jsonPath("$.content[0].mediaId").value(pdf))
                .andExpect(jsonPath("$.content[0].issues").value(contains("INVALID_PUBLIC_EXTENSION")))
                .andExpect(jsonPath("$.content[1].mediaId").value(unused))
                .andExpect(jsonPath("$.content[1].issues").value(contains("UNREFERENCED_IMAGE")))
                .andExpect(jsonPath("$.content[2].mediaId").value(both))
                .andExpect(jsonPath("$.content[2].issues").value(contains("INVALID_PUBLIC_EXTENSION", "UNREFERENCED_IMAGE")));
    }

    @Test
    void listsOrphanedFilesFromBothMediaRootsWithoutChangingRowsOrFiles() throws Exception {
        var healthy = row("private/healthy.pdf", MediaCategory.DIPLOMA);
        var missing = row("private/missing.pdf", MediaCategory.CERTIFICATE);
        var before = media.findAll();
        file(healthy.getStorageKey());
        file("private/legacy/extra.pdf");
        file("public/extra.png");
        file("public/.media-upload.tmp");
        file("other/ignore.pdf");
        Files.createSymbolicLink(root.resolve("public/link"), root.resolve("other"));

        mvc.perform(get(REPORT).with(TestDataUtil.mockUser("ROLE_ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.content.length()").value(3))
                .andExpect(jsonPath("$.content[0].mediaId").value(missing.getId()))
                .andExpect(jsonPath("$.content[1].storageKey").value("private/legacy/extra.pdf"))
                .andExpect(jsonPath("$.content[1].issues").value(contains("FILE_WITHOUT_ROW")))
                .andExpect(jsonPath("$.content[2].storageKey").value("public/extra.png"))
                .andExpect(jsonPath("$.content[2].issues").value(contains("FILE_WITHOUT_ROW")));

        assertThat(media.findAll()).usingRecursiveFieldByFieldElementComparator()
                .containsExactlyInAnyOrderElementsOf(before);
        assertThat(root.resolve("private/missing.pdf")).doesNotExist();
        for (String path : List.of("private/healthy.pdf", "private/legacy/extra.pdf", "public/extra.png",
                "public/.media-upload.tmp", "other/ignore.pdf")) {
            assertThat(Files.readString(root.resolve(path))).isEqualTo("fixture");
        }
    }

    @Test
    void smallPagesResumeAfterHealthyRowsAndAcrossBothStorageRoots() throws Exception {
        var first = row("private/first.pdf", MediaCategory.DIPLOMA);
        image("public/healthy.png", MediaCategory.USER_PHOTO);
        var last = row("private/last.pdf", MediaCategory.CERTIFICATE);
        file("private/c.pdf");
        file("private/a.pdf");
        file("private/b.pdf");
        file("public/extra.png");

        String cursor = "";
        var ids = new ArrayList<Integer>();
        var keys = new ArrayList<String>();
        for (int i = 0; cursor != null && i < 10; i++) {
            var result = mvc.perform(get(REPORT).with(TestDataUtil.mockUser("ROLE_ADMIN"))
                            .param("size", "2").param("cursor", cursor))
                    .andExpect(status().isOk()).andReturn();
            var page = mapper.readTree(result.getResponse().getContentAsByteArray());
            assertThat(page.get("content").size()).isLessThanOrEqualTo(2);
            for (var finding : page.get("content")) {
                if (finding.hasNonNull("mediaId")) {
                    ids.add(finding.get("mediaId").asInt());
                } else {
                    keys.add(finding.get("storageKey").asText());
                }
            }
            cursor = page.path("nextCursor").asText(null);
        }
        assertThat(cursor).isNull();
        assertThat(ids).containsExactly(first.getId(), last.getId());
        assertThat(keys).containsExactlyInAnyOrder("private/a.pdf", "private/b.pdf", "private/c.pdf", "public/extra.png");
        assertThat(keys.getLast()).isEqualTo("public/extra.png");

        mvc.perform(get(REPORT).with(TestDataUtil.mockUser("ROLE_ADMIN")).param("size", "101"))
                .andExpect(status().isBadRequest());
        mvc.perform(get(REPORT).with(TestDataUtil.mockUser("ROLE_ADMIN")).param("cursor", "invalid"))
                .andExpect(status().isBadRequest());
    }

    @Test
    void deletionBetweenPagesDoesNotHideSubsequentOrphans() throws Exception {
        var documents = new ArrayList<>(List.of("private/one.pdf", "private/two.pdf"));
        for (var key : documents) {
            file(key);
        }
        file("public/still-here.png");

        var first = mvc.perform(get(REPORT).with(TestDataUtil.mockUser("ROLE_ADMIN")).param("size", "1"))
                .andExpect(status().isOk()).andReturn();
        var page = mapper.readTree(first.getResponse().getContentAsByteArray());
        String seen = page.at("/content/0/storageKey").asText();
        assertThat(documents.remove(seen)).isTrue();
        Files.delete(root.resolve(documents.getFirst()));

        String cursor = page.get("nextCursor").asText();
        var remaining = new ArrayList<String>();
        for (int i = 0; cursor != null && i < 3; i++) {
            var next = mvc.perform(get(REPORT).with(TestDataUtil.mockUser("ROLE_ADMIN"))
                            .param("size", "1").param("cursor", cursor))
                    .andExpect(status().isOk()).andReturn();
            page = mapper.readTree(next.getResponse().getContentAsByteArray());
            for (var finding : page.get("content")) {
                remaining.add(finding.get("storageKey").asText());
            }
            cursor = page.path("nextCursor").asText(null);
        }
        assertThat(cursor).isNull();
        assertThat(remaining).containsExactly("public/still-here.png");
    }

    @Test
    void diskScanBudgetsEveryEntryEvenIfItProducesNoFinding() throws Exception {
        file("private/archive/year/extra.pdf");
        file("public/avatars/healthy.png");
        row("public/avatars/healthy.png", MediaCategory.USER_PHOTO);
        file("public/.media-upload.tmp");
        file("public/invalid\\key");
        Files.createSymbolicLink(root.resolve("public/link"), root.resolve("private"));

        String cursor = "private/";
        var keys = new ArrayList<String>();
        int pages = 0;
        while (cursor != null && pages < 12) {
            var result = mvc.perform(get(REPORT).with(TestDataUtil.mockUser("ROLE_ADMIN"))
                            .param("size", "1").param("cursor", cursor))
                    .andExpect(status().isOk()).andReturn();
            var page = mapper.readTree(result.getResponse().getContentAsByteArray());
            pages++;
            if (pages <= 2) {
                // Reaching the first file requires visiting archive and year on separate pages.
                assertThat(page.get("content").size()).isZero();
            }
            for (var finding : page.get("content")) {
                keys.add(finding.get("storageKey").asText());
            }
            cursor = page.path("nextCursor").asText(null);
        }
        assertThat(cursor).isNull();
        assertThat(pages).isBetween(8, 10);
        assertThat(keys).containsExactly("private/archive/year/extra.pdf");
    }

    @Test
    void diskCursorCannotBeReplayedAfterTheInventoryCompletes() throws Exception {
        file("public/extra.png");
        var first = mvc.perform(get(REPORT).with(TestDataUtil.mockUser("ROLE_ADMIN")).param("size", "1"))
                .andExpect(status().isOk()).andReturn();
        String cursor = mapper.readTree(first.getResponse().getContentAsByteArray()).get("nextCursor").asText();
        mvc.perform(get(REPORT).with(TestDataUtil.mockUser("ROLE_ADMIN")).param("cursor", cursor))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.nextCursor").doesNotExist());
        mvc.perform(get(REPORT).with(TestDataUtil.mockUser("ROLE_ADMIN")).param("cursor", cursor))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.cursor").isNotEmpty());
    }

    @Test
    void nonNumericPageSizeIsAFieldError() throws Exception {
        mvc.perform(get(REPORT).with(TestDataUtil.mockUser("ROLE_ADMIN")).param("size", "abc"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.size").isNotEmpty());
    }

    @Test
    void rejectsOverflowingMediaIdsInsteadOfRestartingTheScan() throws Exception {
        mvc.perform(get(REPORT).with(TestDataUtil.mockUser("ROLE_ADMIN")).param("cursor", "4294967295"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.cursor").isNotEmpty());
    }

    private int image(String key, MediaCategory category) throws Exception {
        file(key);
        return row(key, category).getId();
    }

    private Media row(String key, MediaCategory category) {
        return media.save(Media.builder().storageKey(key).category(category).visibility(category.getVisibility()).build());
    }

    private void file(String key) throws Exception {
        var path = root.resolve(key);
        Files.createDirectories(path.getParent());
        Files.writeString(path, "fixture");
    }
}
