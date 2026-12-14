package com.bowe.meetstudent.integration.controllers;

import com.bowe.meetstudent.support.ResetStateExtension;
import org.junit.jupiter.api.RepeatedTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@ExtendWith({ResetStateExtension.class, OutputCaptureExtension.class})
class CspReportIntegrationTests {

    private static final String REPORT = """
            {"csp-report":{"document-uri":"https://example.test/reset?token=secret-url",
             "effective-directive":"script-src-elem","original-policy":"script-src 'nonce-secret-policy'",
             "blocked-uri":"https://secret-origin", "script-sample":"secret-script"}}
            """;

    @Autowired private MockMvc mockMvc;

    private ResultActions report(String ip, String json) throws Exception {
        return mockMvc.perform(post("/api/v1/csp-report").contentType("application/csp-report")
                .with(request -> {
                    request.setRemoteAddr(ip);
                    return request;
                })
                .content(json));
    }

    @Test
    void anonymousReportLogsOnlyAnAllowlistedDirective(CapturedOutput output) throws Exception {
        report("192.0.2.1", REPORT).andExpect(status().isNoContent());
        report("192.0.2.1", REPORT.replace("script-src-elem", "secret-directive\\nFORGED"))
                .andExpect(status().isBadRequest());

        assertThat(output.getAll()).contains("CSP violation: script-src-elem")
                .doesNotContain("secret-", "FORGED");
    }

    @RepeatedTest(2)
    void reportsIncludingMalformedBodiesHaveAnIndependentPerIpBudget() throws Exception {
        for (int i = 0; i < 9; i++) {
            report("192.0.2.2", REPORT).andExpect(status().isNoContent());
        }
        report("192.0.2.2", "{").andExpect(status().isBadRequest());
        report("192.0.2.2", REPORT).andExpect(status().isTooManyRequests())
                .andExpect(header().exists("Retry-After"));
        report("192.0.2.3", REPORT).andExpect(status().isNoContent());
    }

    @Test
    void rejectsOversizeAndTrailingContentWithoutLoggingTheInput(CapturedOutput output) throws Exception {
        report("192.0.2.4", REPORT + " ".repeat(8192)).andExpect(status().isPayloadTooLarge());
        report("192.0.2.4", REPORT + "{}").andExpect(status().isBadRequest());
        report("192.0.2.4", "").andExpect(status().isBadRequest());
        assertThat(output.getAll()).doesNotContain("CSP violation:", "secret-");
    }
}
