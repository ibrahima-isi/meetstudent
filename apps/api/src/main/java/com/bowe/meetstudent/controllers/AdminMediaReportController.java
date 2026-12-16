package com.bowe.meetstudent.controllers;

import com.bowe.meetstudent.dto.MediaReportDTO;
import com.bowe.meetstudent.services.MediaReportService;
import com.bowe.meetstudent.services.MediaStorage;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

import java.util.Map;

@RestController
@RequiredArgsConstructor
@PreAuthorize("hasRole('ADMIN')")
@Tag(name = "15. Admin media maintenance")
public class AdminMediaReportController {

    private final MediaReportService reports;

    @GetMapping("/api/v1/admin/media/report")
    @Operation(summary = "Inspect media inconsistencies without changing stored data")
    @ApiResponse(responseCode = "200", description = "Media requiring review")
    @ApiResponse(responseCode = "400", description = "Invalid cursor or size outside 1..100")
    @ApiResponse(responseCode = "503", description = "Storage unavailable")
    public ResponseEntity<MediaReportDTO> report(
            @RequestParam(defaultValue = "50") int size,
            @RequestParam(defaultValue = "") String cursor) throws MediaStorage.UnavailableException {
        return ResponseEntity.ok(MediaReportDTO.of(reports.inspect(size, cursor)));
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    ResponseEntity<Map<String, String>> invalidSize(MethodArgumentTypeMismatchException error) {
        return ResponseEntity.badRequest().body(Map.of(error.getName(), "size must be an integer between 1 and 100"));
    }
}
