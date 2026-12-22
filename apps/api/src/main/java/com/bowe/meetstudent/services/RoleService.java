package com.bowe.meetstudent.services;

import com.bowe.meetstudent.entities.Role;
import com.bowe.meetstudent.exceptions.ConflictException;
import com.bowe.meetstudent.exceptions.ResourceNotFoundException;
import com.bowe.meetstudent.repositories.RoleRepository;
import com.bowe.meetstudent.repositories.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Optional;

@Service
@RequiredArgsConstructor
public class RoleService {

    private final RoleRepository roleRepository;
    private final UserRepository userRepository;

    public Role createRole(Role role) {
        if (role.getId() != null || StaffAccess.adminRole(role)) {
            throw new ConflictException("Cannot create a staff role or replace a role by ID");
        }
        return roleRepository.save(role);
    }

    public List<Role> findAllRoles() {
        return roleRepository.findAll();
    }

    public Optional<Role> findRoleById(Integer id) {
        return roleRepository.findById(id);
    }

    public Optional<Role> findRoleByName(String name) {
        if (name == null) {
            return Optional.empty();
        }
        String plain = name.regionMatches(true, 0, "ROLE_", 0, 5) ? name.substring(5) : name;
        return roleRepository.findFirstByNameIgnoreCaseOrderByIdAsc("ROLE_" + plain)
                .or(() -> roleRepository.findFirstByNameIgnoreCaseOrderByIdAsc(plain));
    }

    public Role updateRole(Integer id, Role roleDetails) {
        Role role = roleRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Role not found with id: " + id));

        if (StaffAccess.adminRole(role) || StaffAccess.adminRole(roleDetails)) {
            throw new ConflictException("The staff role is reserved");
        }
        role.setName(roleDetails.getName());
        role.setDescription(roleDetails.getDescription());

        return roleRepository.save(role);
    }

    @Transactional
    public void deleteRole(Integer id) {
        Role role = roleRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Role not found"));
        if (StaffAccess.adminRole(role) || userRepository.existsByRole(role)) {
            throw new ConflictException("This role is still assigned to users");
        }
        roleRepository.delete(role);
    }
}
