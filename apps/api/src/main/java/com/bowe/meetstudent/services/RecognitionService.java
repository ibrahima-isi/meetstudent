package com.bowe.meetstudent.services;

import com.bowe.meetstudent.exceptions.ResourceNotFoundException;
import com.bowe.meetstudent.repositories.ProgramRepository;
import com.bowe.meetstudent.repositories.RecognitionRepository.Decision;
import com.bowe.meetstudent.repositories.RecognitionRepository;
import com.bowe.meetstudent.repositories.SchoolRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.net.URI;
import java.util.List;
import java.util.regex.Pattern;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class RecognitionService {
    private static final Pattern DIRECTORY_SLUG = Pattern.compile("[a-zA-Z0-9_-]+/?");
    private static final Pattern ARCHIVED_MINISTRY_PDF = Pattern.compile(
            "https://web[.]archive[.]org/web/[0-9]{14}id_/https://mesrisenegal[.]sn/wp-content/uploads/"
                    + "[0-9]{4}/[0-9]{2}/[a-zA-Z0-9_-]+[.]pdf(#page=[0-9]+)?");

    private final SchoolRepository schools;
    private final ProgramRepository programs;
    private final RecognitionRepository recognitions;

    public Page<Decision> forSchool(int id, Pageable pageable) {
        if (!schools.existsById(id)) throw new ResourceNotFoundException("School not found");
        return verifiedPage(recognitions.forSchool(id), pageable);
    }

    public Page<Decision> forProgram(int id, Pageable pageable) {
        if (!programs.existsById(id)) throw new ResourceNotFoundException("Program not found");
        return verifiedPage(recognitions.forProgram(id), pageable);
    }

    // Validate sources before computing totals so invalid links cannot create gaps between pages.
    private Page<Decision> verifiedPage(List<Decision> decisions, Pageable pageable) {
        var page = PageRequest.of(pageable.getPageNumber(), pageable.getPageSize());
        var verified = decisions.stream().filter(this::hasOfficialSource).toList();
        int start = (int) Math.min(page.getOffset(), verified.size());
        int end = Math.min(start + page.getPageSize(), verified.size());
        return new PageImpl<>(verified.subList(start, end), page, verified.size());
    }

    public String schoolSource(int id) {
        return recognitions.schoolSource(id).filter(url -> isListing(url, "/ecoles/")).orElse(null);
    }

    public String programSource(int id) {
        return recognitions.programSource(id).filter(url -> isListing(url, "/formations/")).orElse(null);
    }

    private boolean isListing(String sourceUrl, String directory) {
        if (ARCHIVED_MINISTRY_PDF.matcher(sourceUrl).matches()) return true;
        var url = trustedHttps(sourceUrl);
        if (url == null) return false;
        return switch (url.getHost()) {
            case "www.sencampus.com" -> url.getRawPath().startsWith(directory)
                    && DIRECTORY_SLUG.matcher(url.getRawPath().substring(directory.length())).matches();
            case "admission.urdfs.sn", "urdfs.sn", "aims-senegal.org", "formations.campusen.sn", "orientation.campusen.sn", "www.ugb.sn" -> true;
            default -> authority(url) != null;
        };
    }

    private boolean hasOfficialSource(Decision decision) {
        if (decision.reference() == null || decision.reference().isBlank() || decision.sourceUrl() == null) {
            return false;
        }
        if ("MESRI".equals(decision.authority()) && ARCHIVED_MINISTRY_PDF.matcher(decision.sourceUrl()).matches()) {
            return true;
        }
        var url = trustedHttps(decision.sourceUrl());
        return url != null && decision.authority().equals(authority(url));
    }

    private String authority(URI url) {
        return switch (url.getHost()) {
            case "mesrisenegal.sn", "www.mesrisenegal.sn" -> "MESRI";
            case "anaqsup.sn", "www.anaqsup.sn" -> "ANAQ-Sup";
            case "lecames.org", "www.lecames.org" -> "CAMES";
            default -> null;
        };
    }

    private URI trustedHttps(String sourceUrl) {
        try {
            var url = URI.create(sourceUrl);
            return "https".equalsIgnoreCase(url.getScheme()) && url.getRawUserInfo() == null && url.getPort() == -1
                    && url.getHost() != null && url.equals(url.normalize()) ? url : null;
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
