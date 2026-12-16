package com.bowe.meetstudent.services;

import com.bowe.meetstudent.config.ContactProperties;
import org.springframework.stereotype.Component;

import java.time.Clock;

/** A separate sliding IP window so reports never consume the contact form budget. */
@Component
public class CspReportRateLimiter {

    private final ContactRateLimiter limiter;

    public CspReportRateLimiter(Clock clock) {
        var config = new ContactProperties();
        config.getRateLimit().setWindowMinutes(1);
        config.getRateLimit().setMaxPerWindow(10);
        limiter = new ContactRateLimiter(config, clock);
    }

    public void check(String client) {
        limiter.check(client);
    }
}
