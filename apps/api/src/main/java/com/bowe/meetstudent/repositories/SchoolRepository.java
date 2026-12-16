package com.bowe.meetstudent.repositories;

import com.bowe.meetstudent.entities.School;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;

import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import org.springframework.data.repository.query.Param;

@Repository
public interface SchoolRepository extends JpaRepository<School, Integer> {

    String FOLD_PREFIX = "translate(lower(trim(";
    String FOLD_SUFFIX = ")), 'àâäçéèêëîïôöùûüÿ', 'aaaceeeeiioouuuy')";
    String CITY_KEY = FOLD_PREFIX + "s.address.city" + FOLD_SUFFIX;
    String CITY_PARAM_KEY = FOLD_PREFIX + ":#{#filter.city}" + FOLD_SUFFIX;
    String TAG_NAME_KEY = FOLD_PREFIX + "st.name" + FOLD_SUFFIX;

    interface CityLabel {
        String getCityKey();
        String getLabel();
    }

    record SearchFilter(
            String city,
            String country,
            String programName,
            String tagName,
            String name,
            boolean filterStatus,
            Collection<String> statusTags
    ) {
        public SearchFilter {
            city = city == null ? "" : city.trim();
            country = country == null ? "" : country.trim();
            programName = programName == null ? "" : programName.trim();
            tagName = tagName == null ? "" : tagName.trim();
            name = name == null ? "" : name.trim();
            statusTags = (filterStatus && statusTags != null && !statusTags.isEmpty())
                    ? List.copyOf(statusTags)
                    : List.of("");
        }
    }

    @Query("SELECT DISTINCT " + CITY_KEY + " AS cityKey, TRIM(s.address.city) AS label " +
           "FROM School s WHERE TRIM(s.address.city) <> '' ORDER BY label")
    List<CityLabel> findCityLabels();

    Optional<School> findByNameIgnoreCase(String name);

    /** Wishlist links are owned by the user side, so the school side must clear them itself (the FK has no cascade). */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query(value = "DELETE FROM user_wishlist WHERE school_id = :schoolId", nativeQuery = true)
    void deleteWishlistLinks(@Param("schoolId") Integer schoolId);

    Page<School> findSchoolByNameContainingIgnoreCase(String name, Pageable pageable);

    Page<School> findSchoolByAddress_City(String city, Pageable pageable);

    Page<School> findSchoolByAddress_Country(String country, Pageable pageable);

    @Query("SELECT DISTINCT s FROM School s " +
           "LEFT JOIN s.programs p " +
           "LEFT JOIN s.tags t " +
           "WHERE (:#{#filter.city} = '' OR " + CITY_KEY + " = " + CITY_PARAM_KEY + ") " +
           "AND (:#{#filter.country} = '' OR LOWER(s.address.country) = LOWER(CAST(:#{#filter.country} AS text))) " +
           "AND (:#{#filter.programName} = '' OR LOWER(p.name) LIKE LOWER(CONCAT('%', CAST(:#{#filter.programName} AS text), '%'))) " +
           "AND (:#{#filter.tagName} = '' OR LOWER(t.name) = LOWER(CAST(:#{#filter.tagName} AS text))) " +
           "AND (:#{#filter.name} = '' OR LOCATE(LOWER(:#{#filter.name}), LOWER(s.name)) > 0) " +
           "AND (:#{#filter.filterStatus} = false OR EXISTS (SELECT 1 FROM School tagged JOIN tagged.tags st " +
           "WHERE tagged.id = s.id AND " + TAG_NAME_KEY + " IN (:#{#filter.statusTags})))")
    Page<School> searchSchools(@Param("filter") SearchFilter filter, Pageable pageable);

    @Query("SELECT s FROM School s LEFT JOIN s.schoolRates r GROUP BY s.id ORDER BY AVG(r.note) DESC NULLS LAST")
    Page<School> findAllByOrderByAverageRateDesc(Pageable pageable);

    @Query("SELECT s FROM School s LEFT JOIN s.schoolRates r GROUP BY s.id ORDER BY AVG(r.note) ASC NULLS LAST")
    Page<School> findAllByOrderByAverageRateAsc(Pageable pageable);
}
