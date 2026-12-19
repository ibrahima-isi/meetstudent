package com.bowe.meetstudent.services;

import com.bowe.meetstudent.exceptions.FieldValidationException;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.channels.Channels;
import java.nio.channels.FileChannel;
import java.nio.file.DirectoryIteratorException;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.NoSuchFileException;
import java.nio.file.Path;
import java.nio.file.SecureDirectoryStream;
import java.nio.file.StandardCopyOption;
import java.nio.file.attribute.BasicFileAttributeView;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

@Service
@ConditionalOnProperty(name = "file.storage-backend", havingValue = "disk", matchIfMissing = true)
public class DiskMediaStorage implements MediaStorage {

    private static final Pattern TEMPORARY_FILE = Pattern.compile("[.]media-.*[.]tmp");
    // Each inventory holds one directory stream per open level.
    private static final int MAX_DEPTH = 32;
    private static final int MAX_SCANS = 4;
    private static final long IDLE_NANOS = TimeUnit.MINUTES.toNanos(5);
    private final Map<String, Scan> scans = new HashMap<>();
    private final ScheduledExecutorService cleanup = Executors.newSingleThreadScheduledExecutor(
            Thread.ofVirtual().name("media-scan-cleanup").factory());
    private final Path publicDir;
    private final Path privateDir;

    public DiskMediaStorage(@Value("${file.upload-dir:uploads}") String uploadDir,
                            @Value("${file.private-dir:storage/private}") String privateDir) {
        this.publicDir = Path.of(uploadDir, "public").toAbsolutePath().normalize();
        this.privateDir = Path.of(privateDir).toAbsolutePath().normalize();
    }

    @Override
    public void write(String key, byte[] content, String contentType) throws IOException {
        Path target = resolve(key);
        Files.createDirectories(target.getParent());
        Path temporary = Files.createFile(target.resolveSibling(".media-" + UUID.randomUUID() + ".tmp"));
        try {
            Files.write(temporary, content);
            Files.move(temporary, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } finally {
            Files.deleteIfExists(temporary);
        }
    }

    @Override
    public Metadata stat(String key) throws IOException {
        try {
            var attributes = Files.readAttributes(resolve(key), BasicFileAttributes.class);
            if (!attributes.isRegularFile()) {
                throw new MissingObjectException();
            }
            return new Metadata(attributes.size(), attributes.lastModifiedTime().toInstant());
        } catch (NoSuchFileException e) {
            throw new MissingObjectException();
        }
    }

    @Override
    public InputStream open(String key) throws IOException {
        try {
            return Files.newInputStream(resolve(key));
        } catch (NoSuchFileException e) {
            throw new MissingObjectException();
        }
    }

    @Override
    public InputStream openRange(String key, long offset, long length) throws IOException {
        if (offset < 0 || length <= 0) {
            throw new IllegalArgumentException("A byte range needs a non-negative offset and positive length");
        }
        FileChannel channel;
        try {
            channel = FileChannel.open(resolve(key));
        } catch (NoSuchFileException e) {
            throw new MissingObjectException();
        }
        try {
            channel.position(offset);
            return new RangeInputStream(Channels.newInputStream(channel), length);
        } catch (IOException | RuntimeException e) {
            channel.close();
            throw e;
        }
    }

    @Override
    public void delete(String key) throws IOException {
        try {
            Files.deleteIfExists(resolve(key));
        } catch (MissingObjectException ignored) {
            // Symlinks are outside the set of stored media objects.
        }
    }

    @PostConstruct
    void scheduleCleanup() {
        cleanup.scheduleWithFixedDelay(this::expireScans, 1, 1, TimeUnit.MINUTES);
    }

    private synchronized void expireScans() {
        scans.values().removeIf(scan -> {
            if (System.nanoTime() - scan.lastUsed < IDLE_NANOS) {
                return false;
            }
            scan.close();
            return true;
        });
    }

    @PreDestroy
    synchronized void closeScans() {
        cleanup.shutdownNow();
        scans.values().forEach(Scan::close);
        scans.clear();
    }

    @Override
    public synchronized KeyPage listKeys(String prefix, String cursor, int limit) throws UnavailableException {
        var root = prefix.equals("public/") ? publicDir : privateDir;
        expireScans();
        Scan scan = null;
        boolean retained = false;
        try {
            if (!cursor.equals(prefix)) {
                scan = scans.remove(cursor);
                if (scan == null) {
                    throw new FieldValidationException("cursor", "Invalid or expired disk cursor");
                }
            }
            if (Files.isSymbolicLink(root) || Files.notExists(root, LinkOption.NOFOLLOW_LINKS)) {
                return new KeyPage(List.of(), 0, null);
            }
            if (scan == null) {
                if (scans.size() >= MAX_SCANS) {
                    throw new UnavailableException("Too many active disk inventories");
                }
                try {
                    scan = new Scan(root);
                } catch (NoSuchFileException missing) {
                    return new KeyPage(List.of(), 0, null);
                }
            }

            var keys = new ArrayList<String>();
            for (int inspected = 0; inspected < limit; inspected++) {
                var path = scan.nextEntry();
                if (path == null) {
                    return new KeyPage(keys, inspected, null);
                }
                try {
                    var attributes = scan.attributes(path);
                    if (attributes.isDirectory()) {
                        scan.descend(path);
                    } else if (attributes.isRegularFile() && !TEMPORARY_FILE.matcher(path.getFileName().toString()).matches()) {
                        String key = prefix + root.relativize(path).toString().replace(File.separatorChar, '/');
                        if (MediaStorage.isValidKey(key)) {
                            keys.add(key);
                        }
                    }
                } catch (NoSuchFileException missing) {
                    // A buffered directory entry may disappear between pages. It still consumes budget.
                }
            }

            // Do not peek at another entry. Even the last full page may need an empty continuation.
            String next = prefix + UUID.randomUUID();
            scan.lastUsed = System.nanoTime();
            scans.put(next, scan);
            retained = true;
            return new KeyPage(keys, limit, next);
        } catch (UnavailableException e) {
            throw e;
        } catch (IOException | DirectoryIteratorException e) {
            throw new UnavailableException("Cannot list media files");
        } finally {
            if (scan != null && !retained) {
                scan.close();
            }
        }
    }

    private record Directory(DirectoryStream<Path> stream, Iterator<Path> entries) {}

    private static final class Scan {
        private final ArrayDeque<Directory> directories = new ArrayDeque<>();
        private long lastUsed;

        private Scan(Path root) throws IOException {
            descend(root);
        }

        // Resolve children relative to the open directory handle when the provider supports it.
        private BasicFileAttributes attributes(Path path) throws IOException {
            if (directories.peek().stream() instanceof SecureDirectoryStream<Path> parent) {
                return parent.getFileAttributeView(path.getFileName(), BasicFileAttributeView.class,
                        LinkOption.NOFOLLOW_LINKS).readAttributes();
            }
            return Files.readAttributes(path, BasicFileAttributes.class, LinkOption.NOFOLLOW_LINKS);
        }

        private void descend(Path path) throws IOException {
            if (directories.size() >= MAX_DEPTH) {
                throw new UnavailableException("Media directory exceeds inventory depth limit");
            }
            var stream = !directories.isEmpty() && directories.peek().stream() instanceof SecureDirectoryStream<Path> parent
                    ? parent.newDirectoryStream(path.getFileName(), LinkOption.NOFOLLOW_LINKS)
                    : Files.newDirectoryStream(path);
            directories.push(new Directory(stream, stream.iterator()));
        }

        private Path nextEntry() throws IOException {
            while (!directories.isEmpty()) {
                var entries = directories.peek().entries();
                if (entries.hasNext()) {
                    return entries.next();
                }
                directories.pop().stream().close();
            }
            return null;
        }

        private void close() {
            while (!directories.isEmpty()) {
                try {
                    directories.pop().stream().close();
                } catch (IOException ignored) {
                    // Keep releasing the other levels after an error or expiry.
                }
            }
        }
    }

    private Path resolve(String key) throws IOException {
        if (!MediaStorage.isValidKey(key)) {
            throw new IOException("Invalid storage key");
        }
        Path root = key.startsWith("public/") ? publicDir : privateDir;
        if (Files.isSymbolicLink(root)) {
            throw new MissingObjectException();
        }
        Path path = root;
        for (String segment : key.substring(key.indexOf('/') + 1).split("/")) {
            path = path.resolve(segment);
            if (Files.isSymbolicLink(path)) {
                throw new MissingObjectException();
            }
        }
        Path normalized = path.toAbsolutePath().normalize();
        if (!normalized.startsWith(root)) {
            throw new IOException("Invalid storage key");
        }
        if (normalized.equals(root)) {
            throw new IOException("Invalid storage key");
        }
        return normalized;
    }

    private static class RangeInputStream extends InputStream {
        private final InputStream input;
        private long remaining;

        private RangeInputStream(InputStream input, long length) {
            this.input = input;
            this.remaining = length;
        }

        @Override
        public int read() throws IOException {
            if (remaining == 0) {
                return -1;
            }
            int value = input.read();
            if (value >= 0) {
                remaining--;
            }
            return value;
        }

        @Override
        public int read(byte[] bytes, int offset, int length) throws IOException {
            Objects.checkFromIndexSize(offset, length, bytes.length);
            if (length == 0) {
                return 0;
            }
            if (remaining == 0) {
                return -1;
            }
            int read = input.read(bytes, offset, (int) Math.min(remaining, length));
            if (read > 0) {
                remaining -= read;
            }
            return read;
        }

        @Override
        public void close() throws IOException {
            input.close();
        }
    }
}
