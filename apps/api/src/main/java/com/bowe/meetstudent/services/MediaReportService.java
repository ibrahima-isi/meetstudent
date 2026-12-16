package com.bowe.meetstudent.services;

import com.bowe.meetstudent.entities.Media;
import com.bowe.meetstudent.entities.enums.MediaVisibility;
import com.bowe.meetstudent.exceptions.FieldValidationException;
import com.bowe.meetstudent.repositories.MediaRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class MediaReportService {

    public record Report(List<Finding> findings, String nextCursor) {}
    public record Finding(Integer mediaId, String storageKey, List<Issue> issues) {}

    public enum Issue {
        MISSING_FILE, FILE_WITHOUT_ROW, INVALID_PUBLIC_EXTENSION, UNREFERENCED_IMAGE
    }

    private final MediaRepository media;
    private final MediaStorage storage;

    // Budget the items inspected, including healthy ones. A page may be empty with more to inspect.
    public Report inspect(int size, String cursor) throws MediaStorage.UnavailableException {
        if (size < 1 || size > 100) {
            throw new FieldValidationException("size", "size must be between 1 and 100");
        }
        var findings = new ArrayList<Finding>();
        if (!cursor.startsWith("private/") && !cursor.startsWith("public/")) {
            var rows = media.findByIdGreaterThanOrderByIdAsc(afterId(cursor), PageRequest.ofSize(size));
            inspectRows(rows.getContent(), findings);
            if (rows.hasNext()) {
                return new Report(findings, rows.getContent().getLast().getId().toString());
            }
            size -= rows.getNumberOfElements();
            cursor = "private/";
        }
        while (cursor != null && size > 0) {
            boolean isPrivate = cursor.startsWith("private/");
            var page = storage.listKeys(isPrivate ? "private/" : "public/", cursor, size);
            inspectKeys(page.keys(), findings);
            if (page.nextCursor() != null) {
                return new Report(findings, page.nextCursor());
            }
            size -= page.inspected();
            cursor = isPrivate ? "public/" : null;
        }
        return new Report(findings, cursor);
    }

    private int afterId(String cursor) {
        if (cursor.isEmpty()) {
            return 0;
        }
        if (cursor.matches("[1-9][0-9]{0,9}")) {
            long id = Long.parseLong(cursor);
            if (id <= Integer.MAX_VALUE) {
                return (int) id;
            }
        }
        throw new FieldValidationException("cursor", "Invalid report cursor");
    }

    private void inspectKeys(List<String> keys, List<Finding> findings) {
        var valid = keys.stream().filter(MediaStorage::isValidKey).toList();
        if (valid.isEmpty()) {
            return;
        }
        var existing = media.existingStorageKeys(valid);
        for (String key : valid) {
            if (!existing.contains(key)) {
                findings.add(new Finding(null, key, List.of(Issue.FILE_WITHOUT_ROW)));
            }
        }
    }

    private void inspectRows(List<Media> rows, List<Finding> findings) throws MediaStorage.UnavailableException {
        var images = rows.stream().filter(this::isEntityImage).map(Media::getId).toList();
        var referenced = images.isEmpty() ? Set.<Integer>of() : media.referencedImageIds(images);
        for (var row : rows) {
            var issues = new ArrayList<Issue>();
            if (missing(row.getStorageKey())) {
                issues.add(Issue.MISSING_FILE);
            }
            if (row.getVisibility() == MediaVisibility.PUBLIC && !hasAllowedExtension(row)) {
                issues.add(Issue.INVALID_PUBLIC_EXTENSION);
            }
            if (isEntityImage(row) && !referenced.contains(row.getId())) {
                issues.add(Issue.UNREFERENCED_IMAGE);
            }
            if (!issues.isEmpty()) {
                findings.add(new Finding(row.getId(), null, issues));
            }
        }
    }

    private boolean isEntityImage(Media row) {
        return switch (row.getCategory()) {
            case SCHOOL_LOGO, SCHOOL_COVER, PROGRAM_PHOTO, COURSE_PHOTO -> true;
            default -> false;
        };
    }

    private boolean hasAllowedExtension(Media row) {
        String key = row.getStorageKey();
        String extension = key.substring(key.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        return row.getCategory().getAllowedExtensions().contains(extension);
    }

    private boolean missing(String key) throws MediaStorage.UnavailableException {
        if (!MediaStorage.isValidKey(key)) {
            return true;
        }
        try {
            storage.stat(key);
            return false;
        } catch (MediaStorage.MissingObjectException e) {
            return true;
        } catch (IOException e) {
            throw new MediaStorage.UnavailableException("Cannot inspect media metadata");
        }
    }
}
