package com.bowe.meetstudent.repositories;

import com.bowe.meetstudent.entities.Role;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.Optional;

@Repository
public interface RoleRepository extends JpaRepository<Role, Integer> {
    @org.springframework.data.jpa.repository.Lock(jakarta.persistence.LockModeType.PESSIMISTIC_WRITE)
    Optional<Role> findFirstByNameOrderByIdAsc(String name);

    Optional<Role> findByName(String name);

    Optional<Role> findFirstByNameIgnoreCaseOrderByIdAsc(String name);
}
