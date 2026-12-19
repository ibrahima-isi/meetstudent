package com.bowe.meetstudent.unit.services;

import com.bowe.meetstudent.services.DiskMediaStorage;
import com.bowe.meetstudent.services.MediaStorage;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import static java.nio.charset.StandardCharsets.US_ASCII;
import static org.junit.jupiter.api.Assertions.*;

class DiskMediaStorageTest {

    @TempDir
    Path tempDir;

    private MediaStorage storage;

    @BeforeEach
    void setUp() {
        storage = new DiskMediaStorage(tempDir.resolve("uploads").toString(),
                tempDir.resolve("storage/private").toString());
    }

    @Test
    void writeKeepsPrivateDocumentsOnTheExistingPrivateVolume() throws IOException {
        storage.write("private/document.pdf", "hello".getBytes(US_ASCII), "application/pdf");

        assertTrue(Files.exists(tempDir.resolve("storage/private/document.pdf")));
        assertFalse(Files.exists(tempDir.resolve("uploads/private/document.pdf")));
    }

    @Test
    void writeKeepsPublicImagesOnTheExistingUploadVolume() throws IOException {
        storage.write("public/logo.png", "img".getBytes(US_ASCII), "image/png");

        assertTrue(Files.exists(tempDir.resolve("uploads/public/logo.png")));
    }

    @Test
    void openStreamsExistingDiskContent() throws IOException {
        storage.write("private/data.pdf", "data".getBytes(US_ASCII), "application/pdf");

        try (var input = storage.open("private/data.pdf")) {
            assertArrayEquals("data".getBytes(US_ASCII), input.readAllBytes());
        }
    }

    @Test
    void deleteIsIdempotent() throws IOException {
        String key = "private/document.pdf";
        storage.write(key, "x".getBytes(US_ASCII), "application/pdf");

        storage.delete(key);
        storage.delete(key);
        assertThrows(MediaStorage.MissingObjectException.class, () -> storage.open(key));
    }

    @Test
    void concurrentInventoriesStayIndependentAndReleaseTheirSlotsWhenDone() throws IOException {
        storage.write("private/doc.pdf", new byte[]{1}, "application/pdf");
        var cursors = new ArrayList<String>();
        for (int i = 0; i < 4; i++) {
            cursors.add(storage.listKeys("private/", "private/", 1).nextCursor());
        }
        assertThrows(MediaStorage.UnavailableException.class,
                () -> storage.listKeys("private/", "private/", 1));
        for (String cursor : cursors) {
            assertNull(storage.listKeys("private/", cursor, 1).nextCursor());
        }
        var fresh = storage.listKeys("private/", "private/", 2);
        assertEquals(List.of("private/doc.pdf"), fresh.keys());
        assertNull(fresh.nextCursor());
    }

    @Test
    void inventoryNeverFollowsAMediaRootReplacedWithASymlink() throws IOException {
        var root = tempDir.resolve("uploads/public");
        Files.createDirectories(root.resolve("archive/year"));
        storage.write("private/archive/year/doc.pdf", new byte[]{1}, "application/pdf");

        var page = storage.listKeys("public/", "public/", 1);
        assertEquals(1, page.inspected());
        assertNotNull(page.nextCursor());
        Files.move(root, tempDir.resolve("original"));
        Files.createSymbolicLink(root, tempDir.resolve("storage/private"));

        var resumed = storage.listKeys("public/", page.nextCursor(), 10);
        assertTrue(resumed.keys().isEmpty());
        assertNull(resumed.nextCursor());
        var fresh = storage.listKeys("public/", "public/", 10);
        assertTrue(fresh.keys().isEmpty());
        assertNull(fresh.nextCursor());
    }

    @Test
    void loadRejectsPathTraversalKey() {
        assertThrows(IOException.class, () -> storage.open("private/../../etc/passwd"));
        assertThrows(IOException.class, () -> storage.openRange("private/../../etc/passwd", 0, 4));
        assertThrows(IOException.class, () -> storage.openRange("public/../../etc/passwd", 0, 4));
    }

    @Test
    void openRangeStreamsRequestedSlice() throws IOException {
        storage.write("public/sample.txt", "abcdef".getBytes(US_ASCII), "text/plain");

        try (var input = storage.openRange("public/sample.txt", 2, 3)) {
            assertArrayEquals("cde".getBytes(US_ASCII), input.readAllBytes());
        }
    }

    @Test
    void openAndOpenRangeRejectMediaRootReplacedWithASymlink() throws IOException {
        var publicRoot = tempDir.resolve("uploads/public");
        Files.createDirectories(publicRoot.getParent());
        storage.write("private/secret.pdf", "secret".getBytes(US_ASCII), "application/pdf");
        Files.createSymbolicLink(publicRoot, tempDir.resolve("storage/private"));

        assertThrows(MediaStorage.MissingObjectException.class, () -> storage.open("public/secret.pdf"));
        assertThrows(MediaStorage.MissingObjectException.class, () -> storage.openRange("public/secret.pdf", 0, 4));
    }
}
