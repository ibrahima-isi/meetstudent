package com.bowe.meetstudent.dto;

import com.bowe.meetstudent.services.MediaReportService.Issue;
import com.bowe.meetstudent.services.MediaReportService.Report;

import java.util.List;

public record MediaReportDTO(List<Finding> content, String nextCursor) {
    public record Finding(Integer mediaId, String storageKey, List<Issue> issues) {}

    public static MediaReportDTO of(Report report) {
        var content = report.findings().stream()
                .map(finding -> new Finding(finding.mediaId(), finding.storageKey(), finding.issues()))
                .toList();
        return new MediaReportDTO(content, report.nextCursor());
    }
}
