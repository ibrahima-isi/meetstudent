package com.bowe.meetstudent.dto;

/** Years have year precision. A missing end year does not imply indefinite validity. */
public record RecognitionDTO(String authority, String kind, String reference, String sourceUrl,
                             Integer startsAt, Integer endsAt, String scope,
                             Integer programId, String programName) {}
