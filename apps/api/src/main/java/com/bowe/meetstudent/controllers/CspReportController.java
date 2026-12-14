package com.bowe.meetstudent.controllers;

import com.bowe.meetstudent.config.ContactProperties;
import com.bowe.meetstudent.exceptions.ErrorResponse;
import com.bowe.meetstudent.exceptions.FieldValidationException;
import com.bowe.meetstudent.security.ClientIpResolver;
import com.bowe.meetstudent.services.ContactRateLimiter;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.ObjectReader;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.time.Clock;
import java.time.LocalDateTime;
import java.util.Set;

@Slf4j
@RestController
@Tag(name = "Web security")
public class CspReportController {

    private static final int MAX_BYTES = 8192;
    private static final Set<String> DIRECTIVES = Set.of(
            "default-src", "script-src", "script-src-elem", "script-src-attr",
            "style-src", "style-src-elem", "style-src-attr", "img-src", "connect-src",
            "media-src", "font-src", "object-src", "base-uri", "form-action", "frame-ancestors",
            "frame-src", "child-src", "manifest-src", "worker-src");

    private final ClientIpResolver clients;
    private final ContactRateLimiter limiter;
    private final ObjectReader reader;

    public CspReportController(ClientIpResolver clients, ObjectMapper mapper, Clock clock) {
        this.clients = clients;
        this.reader = mapper.reader().with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
        // Reuse the bounded, sliding IP window with its own budget, independent of the contact form.
        var config = new ContactProperties();
        config.getRateLimit().setWindowMinutes(1);
        config.getRateLimit().setMaxPerWindow(10);
        this.limiter = new ContactRateLimiter(config, clock);
    }

    @PostMapping(path = "/api/v1/csp-report", consumes = "application/csp-report")
    @Operation(summary = "Receive a browser CSP violation report")
    @ApiResponse(responseCode = "204", description = "Directive logged")
    @ApiResponse(responseCode = "400", description = "Invalid report")
    @ApiResponse(responseCode = "413", description = "Report exceeds 8 KiB")
    @ApiResponse(responseCode = "429", description = "More than 10 attempts per minute from this IP")
    public ResponseEntity<?> receive(HttpServletRequest request) {
        limiter.check(clients.resolve(request));
        try {
            // Enforce the cap even on chunked requests, before Jackson can allocate a tree.
            var body = request.getInputStream().readNBytes(MAX_BYTES + 1);
            if (body.length > MAX_BYTES) {
                var status = HttpStatus.PAYLOAD_TOO_LARGE;
                return ResponseEntity.status(status).body(new ErrorResponse(LocalDateTime.now(), status.value(),
                        status.getReasonPhrase(), "CSP report exceeds 8 KiB", request.getRequestURI()));
            }
            var report = reader.readTree(body).path("csp-report");
            var directive = report.path("effective-directive").asText(report.path("violated-directive").asText());
            if (DIRECTIVES.contains(directive)) {
                log.warn("CSP violation: {}", directive);
                return ResponseEntity.noContent().build();
            }
        } catch (IOException ignored) {
            // Parser diagnostics can include sensitive portions of the report.
        }
        throw new FieldValidationException("csp-report", "Invalid CSP report");
    }
}
