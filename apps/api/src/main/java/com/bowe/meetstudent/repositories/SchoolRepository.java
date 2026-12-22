package com.bowe.meetstudent.repositories;

import com.bowe.meetstudent.entities.Program;
import com.bowe.meetstudent.entities.School;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

@Repository
public interface SchoolRepository extends JpaRepository<School, Integer> {

    List<School> findAllBy(Pageable pageable);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s from School s where s.id = :id")
    Optional<School> findByIdForUpdate(@Param("id") Integer id);

    // Fetch one bag at a time, after pagination, to avoid a Cartesian product and in-memory paging.
    @Query("select s from School s left join fetch s.tags where s.id in :ids")
    List<School> fetchTags(@Param("ids") List<Integer> ids);

    @Query("select s from School s left join fetch s.programs where s.id in :ids")
    List<School> fetchPrograms(@Param("ids") List<Integer> ids);

    @Query("select p from Program p left join fetch p.courses where p.school.id in :ids")
    List<Program> fetchCourses(@Param("ids") List<Integer> ids);

    interface SchoolAverage {
        Integer getSchoolId();
        Double getAverageRate();
    }

    @Query("select r.school.id as schoolId, avg(r.note) as averageRate from SchoolRate r " +
            "where r.school.id in :ids group by r.school.id")
    List<SchoolAverage> averages(@Param("ids") List<Integer> ids);
    String FOLD_PREFIX = CatalogueTerm.FOLD_PREFIX;
    String FOLD_SUFFIX = CatalogueTerm.FOLD_SUFFIX;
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
            boolean filterStatus,
            Collection<String> statusTags
    ) {
        public SearchFilter {
            city = city == null ? "" : city.trim();
            country = country == null ? "" : country.trim();
            programName = programName == null ? "" : programName.trim();
            tagName = tagName == null ? "" : tagName.trim();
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

    String SCHOOL_NAME = FOLD_PREFIX + "s.name" + FOLD_SUFFIX;
    String SCHOOL_CODE = "replace(replace(replace(lower(s.code), '-', ''), '.', ''), ' ', '')";
    String NAME_MATCH = "(:#{#term.text} = '' OR locate(:#{#term.text}, " + SCHOOL_NAME + ") > 0 " +
            "OR (:#{#term.acronym()} <> '' AND " + SCHOOL_CODE + " = :#{#term.acronym()}) " +
            "OR (trim(s.name) <> '' AND " + SCHOOL_NAME + " IN (:#{#term.schoolNames()})))";

    @Query("SELECT s FROM School s WHERE " + NAME_MATCH)
    List<School> findByTerm(@Param("term") CatalogueTerm term, Pageable pageable);

    @Query("SELECT COUNT(s) FROM School s WHERE " + NAME_MATCH)
    long countByTerm(@Param("term") CatalogueTerm term);

    List<School> findSchoolByAddress_City(String city, Pageable pageable);
    long countByAddress_City(String city);

    List<School> findSchoolByAddress_Country(String country, Pageable pageable);
    long countByAddress_Country(String country);

    String SEARCH = "FROM School s " +
           "LEFT JOIN s.programs p " +
           "LEFT JOIN s.tags t " +
           "WHERE (:#{#filter.city} = '' OR " + CITY_KEY + " = " + CITY_PARAM_KEY + ") " +
           "AND (:#{#filter.country} = '' OR LOWER(s.address.country) = LOWER(CAST(:#{#filter.country} AS text))) " +
           "AND (:#{#filter.programName} = '' OR LOWER(p.name) LIKE LOWER(CONCAT('%', CAST(:#{#filter.programName} AS text), '%'))) " +
           "AND (:#{#filter.tagName} = '' OR LOWER(t.name) = LOWER(CAST(:#{#filter.tagName} AS text))) " +
           "AND " + NAME_MATCH + " " +
           "AND (:#{#filter.filterStatus} = false OR EXISTS (SELECT 1 FROM School tagged JOIN tagged.tags st " +
           "WHERE tagged.id = s.id AND " + TAG_NAME_KEY + " IN (:#{#filter.statusTags})))";

    @Query("SELECT DISTINCT s " + SEARCH)
    List<School> searchSchools(@Param("filter") SearchFilter filter, @Param("term") CatalogueTerm term, Pageable pageable);

    @Query("SELECT COUNT(DISTINCT s.id) " + SEARCH)
    long countMatchingSchools(@Param("filter") SearchFilter filter, @Param("term") CatalogueTerm term);

    interface RankedSchool {
        School getSchool();
        Double getAverageRate();
    }

    String RANKING = "SELECT s as school, AVG(r.note) as averageRate FROM School s " +
            "LEFT JOIN s.schoolRates r GROUP BY s.id ORDER BY AVG(r.note) ";

    @Query(RANKING + "DESC NULLS LAST")
    List<RankedSchool> findAllByOrderByAverageRateDesc(Pageable pageable);

    @Query(RANKING + "ASC NULLS LAST")
    List<RankedSchool> findAllByOrderByAverageRateAsc(Pageable pageable);
}
