package com.bowe.meetstudent.services;

import com.bowe.meetstudent.entities.Media;
import com.bowe.meetstudent.entities.Program;
import com.bowe.meetstudent.entities.School;
import com.bowe.meetstudent.exceptions.ConflictException;
import com.bowe.meetstudent.exceptions.FieldValidationException;
import com.bowe.meetstudent.repositories.MediaRepository;
import com.bowe.meetstudent.repositories.ProgramRepository;
import com.bowe.meetstudent.repositories.CatalogueTerm;
import com.bowe.meetstudent.repositories.SchoolRepository;
import com.bowe.meetstudent.repositories.TagRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

@Service
@RequiredArgsConstructor
public class SchoolService {

    private final SchoolRepository schoolRepository;
    private final MediaRepository mediaRepository;
    private final MediaService mediaService;
    private final TagRepository tagRepository;
    private final ProgramRepository programRepository;
    private final EntityImageValidator imageValidator;

    /** Blank means "no description" (stored null); otherwise the text is stripped. */
    private static String normalizeDescription(String description) {
        if (description == null) return null;
        var stripped = description.strip();
        return stripped.isEmpty() ? null : stripped;
    }

    public School save(School school) {
        school.setDescription(normalizeDescription(school.getDescription()));
        requireExistingTags(school);
        imageValidator.requireSchoolTree(school);
        return this.schoolRepository.save(school);
    }

    public List<School> getSchools() {
        return this.schoolRepository.findAll();
    }

    // A page shares one image index. Mapping nested DTOs never needs another database lookup.
    public record CatalogueEntry(School school, Double averageRate, Map<Integer, Media> images) {}

    @Transactional(readOnly = true)
    public Page<CatalogueEntry> findAll(Pageable pageable) {
        // A Spring Data Page omits the count on a partial page. Keep the same query budget for both.
        var schools = schoolRepository.findAllBy(pageable);
        return catalogue(schools, pageable, schoolRepository.count());
    }

    private Page<CatalogueEntry> catalogue(List<School> schools, Pageable pageable, long total) {
        var averages = new HashMap<Integer, Double>();
        if (!schools.isEmpty()) {
            var ids = schools.stream().map(School::getId).toList();
            schoolRepository.averages(ids).forEach(row -> averages.put(row.getSchoolId(), row.getAverageRate()));
        }
        return catalogue(schools, pageable, total, averages);
    }

    private Page<CatalogueEntry> ranking(List<SchoolRepository.RankedSchool> rows, Pageable pageable) {
        var averages = new HashMap<Integer, Double>();
        rows.forEach(row -> averages.put(row.getSchool().getId(), row.getAverageRate()));
        var schools = rows.stream().map(SchoolRepository.RankedSchool::getSchool).toList();
        return catalogue(schools, pageable, schoolRepository.count(), averages);
    }

    private Page<CatalogueEntry> catalogue(List<School> schools, Pageable pageable, long total,
                                           Map<Integer, Double> averages) {
        if (schools.isEmpty()) return new PageImpl<>(List.of(), pageable, total);
        var ids = schools.stream().map(School::getId).toList();
        schoolRepository.fetchTags(ids);
        schoolRepository.fetchPrograms(ids);
        schoolRepository.fetchCourses(ids);
        var images = new HashMap<Integer, Media>();
        mediaRepository.catalogueImages(ids).forEach(image -> images.put(image.getId(), image));
        var entries = schools.stream()
                .map(school -> new CatalogueEntry(school, averages.get(school.getId()), images)).toList();
        return new PageImpl<>(entries, pageable, total);
    }

    public Optional<School> getSchoolById(int id){
        return this.schoolRepository.findById(id);
    }

    /**
     * Wishlist links (school and program) are cleared first, the FKs have no cascade on every
     * database. The media rows go with the school, the stored files only after the transaction
     * commits, so a failed delete never leaves the school pointing at images that are gone.
     */
    @Transactional
    public void delete(int id){
        this.schoolRepository.findById(id).ifPresent(school -> {
            // Programs and courses go with the school (JPA cascade): so must their photos.
            List<Integer> mediaIds = new ArrayList<>(Arrays.asList(school.getLogoMediaId(), school.getCoverMediaId()));
            if (school.getPrograms() != null) {
                school.getPrograms().forEach(program -> mediaIds.addAll(ProgramService.photoIdsOf(program)));
            }
            List<Integer> programIds = school.getPrograms() == null ? List.of()
                    : school.getPrograms().stream().map(Program::getId).toList();
            programIds.forEach(this.programRepository::deleteWishlistLinks);
            this.schoolRepository.deleteWishlistLinks(id);
            this.schoolRepository.deleteById(id);
            this.schoolRepository.flush();
            mediaService.deleteByIdsAfterCommit(mediaIds);
        });
    }

    public Boolean exists(int id){
        return this.schoolRepository.existsById(id);
    }

    @Transactional(readOnly = true)
    public Page<CatalogueEntry> getSchoolByName(String name, Pageable pageable) {
        var term = new CatalogueTerm(name);
        return catalogue(schoolRepository.findByTerm(term, pageable), pageable, schoolRepository.countByTerm(term));
    }

    @Transactional(readOnly = true)
    public Page<CatalogueEntry> findSchoolByCity(String city, Pageable pageable) {
        String safeCity = (city == null) ? "" : city;
        return catalogue(schoolRepository.findSchoolByAddress_City(safeCity, pageable),
                pageable, schoolRepository.countByAddress_City(safeCity));
    }

    @Transactional(readOnly = true)
    public Page<CatalogueEntry> findSchoolByCountry(String country, Pageable pageable) {
        String safeCountry = (country == null) ? "" : country;
        return catalogue(schoolRepository.findSchoolByAddress_Country(safeCountry, pageable),
                pageable, schoolRepository.countByAddress_Country(safeCountry));
    }

    public enum CatalogueStatus {
        PUBLIC(List.of("public", "etablissement public")),
        PRIVATE(List.of("private", "prive", "etablissement prive"));

        private final List<String> normalizedTags;

        CatalogueStatus(List<String> normalizedTags) {
            this.normalizedTags = normalizedTags;
        }

        public List<String> normalizedTags() {
            return normalizedTags;
        }
    }

    public record SearchCriteria(
            String city,
            String country,
            String programName,
            String tag,
            String name,
            CatalogueStatus status
    ) {}

    public List<String> getCatalogueCities() {
        var labels = new LinkedHashMap<String, String>();
        for (var city : schoolRepository.findCityLabels()) {
            var key = city.getCityKey();
            // Prefer the spelling with accents when both variants exist.
            labels.merge(key, city.getLabel(),
                    (current, candidate) -> current.toLowerCase(Locale.ROOT).equals(key) ? candidate : current);
        }
        return List.copyOf(labels.values());
    }

    @Transactional(readOnly = true)
    public Page<CatalogueEntry> searchSchools(SearchCriteria criteria, Pageable pageable) {
        var filter = new SchoolRepository.SearchFilter(
                criteria.city(),
                criteria.country(),
                criteria.programName(),
                criteria.tag(),
                criteria.status() != null,
                criteria.status() == null ? List.of() : criteria.status().normalizedTags());
        var term = new CatalogueTerm(criteria.name());
        return catalogue(schoolRepository.searchSchools(filter, term, pageable),
                pageable, schoolRepository.countMatchingSchools(filter, term));
    }

    @Transactional(readOnly = true)
    public Page<CatalogueEntry> findAllOrderByRateDesc(Pageable pageable) {
        return ranking(schoolRepository.findAllByOrderByAverageRateDesc(pageable), pageable);
    }

    @Transactional(readOnly = true)
    public Page<CatalogueEntry> findAllOrderByRateAsc(Pageable pageable) {
        return ranking(schoolRepository.findAllByOrderByAverageRateAsc(pageable), pageable);
    }

    @Transactional
    public School patch(Integer id, School updates, Integer logoIdToRemove, Integer coverIdToRemove) {
        return schoolRepository.findByIdForUpdate(id).map(existing -> {
            boolean removeLogo = logoIdToRemove != null;
            boolean removeCover = coverIdToRemove != null;
            if (removeLogo && updates.getLogoMediaId() != null) {
                throw new FieldValidationException("logoMediaId", "A logo cannot be removed and replaced in the same request");
            }
            if (removeCover && updates.getCoverMediaId() != null) {
                throw new FieldValidationException("coverMediaId", "A cover cannot be removed and replaced in the same request");
            }
            // Compare both previews under the school lock before scheduling any deletion.
            if ((removeLogo && !logoIdToRemove.equals(existing.getLogoMediaId()))
                    || (removeCover && !coverIdToRemove.equals(existing.getCoverMediaId()))) {
                throw new ConflictException("School image changed. Reload the school before removing it.");
            }
            requireExistingTags(updates);
            imageValidator.requireSchoolLogo(updates.getLogoMediaId(), existing.getLogoMediaId());
            imageValidator.requireSchoolCover(updates.getCoverMediaId(), existing.getCoverMediaId());

            if (removeLogo || updates.getLogoMediaId() != null) {
                var logoId = removeLogo ? null : updates.getLogoMediaId();
                if (!Objects.equals(logoId, existing.getLogoMediaId())) {
                    mediaService.deleteById(existing.getLogoMediaId());
                    existing.setLogoMediaId(logoId);
                }
            }
            if (removeCover || updates.getCoverMediaId() != null) {
                var coverId = removeCover ? null : updates.getCoverMediaId();
                if (!Objects.equals(coverId, existing.getCoverMediaId())) {
                    mediaService.deleteById(existing.getCoverMediaId());
                    existing.setCoverMediaId(coverId);
                }
            }

            // Map remaining fields
            if (updates.getName() != null) existing.setName(updates.getName());
            if (updates.getCode() != null) existing.setCode(updates.getCode());
            if (updates.getCreation() != null) existing.setCreation(updates.getCreation());
            // Absent keeps the text; an empty string clears it.
            if (updates.getDescription() != null) existing.setDescription(normalizeDescription(updates.getDescription()));
            if (updates.getAddress() != null) existing.setAddress(updates.getAddress());
            if (updates.getTags() != null) existing.setTags(updates.getTags());
            
            return schoolRepository.save(existing);
        }).orElseThrow(() -> new com.bowe.meetstudent.exceptions.ResourceNotFoundException("School not found"));
    }

    /** An unknown tag id in the body is a client error, not a foreign-key failure at flush time. */
    private void requireExistingTags(School school) {
        if (school.getTags() == null || school.getTags().isEmpty()) return;
        var ids = new java.util.LinkedHashSet<Integer>();
        for (var tag : school.getTags()) {
            if (tag == null || tag.getId() == null) throw new FieldValidationException("tags", "Unknown tag");
            ids.add(tag.getId());
        }
        var found = new java.util.HashSet<Integer>();
        tagRepository.findAllById(ids).forEach(t -> found.add(t.getId()));
        for (var id : ids) {
            if (!found.contains(id)) throw new FieldValidationException("tags", "Unknown tag " + id);
        }
    }
}
