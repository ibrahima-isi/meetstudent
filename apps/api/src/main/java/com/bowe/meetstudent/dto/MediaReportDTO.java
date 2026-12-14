package com.bowe.meetstudent.dto;

import java.util.List;

public record MediaReportDTO(List<Finding> content, String nextCursor) {
    public record Finding(Integer mediaId, String storageKey, List<Issue> issues) {}

    public enum Issue {
        MISSING_FILE, FILE_WITHOUT_ROW, INVALID_PUBLIC_EXTENSION, UNREFERENCED_IMAGE
    }
}
