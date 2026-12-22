package com.bowe.meetstudent.unit.services;

import com.bowe.meetstudent.entities.Course;
import com.bowe.meetstudent.entities.Program;
import com.bowe.meetstudent.repositories.CatalogueTerm;
import com.bowe.meetstudent.repositories.ProgramRepository;
import com.bowe.meetstudent.services.EntityImageValidator;
import com.bowe.meetstudent.services.MediaService;
import com.bowe.meetstudent.services.ProgramService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Mockito;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.PageRequest;

import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;

@ExtendWith(MockitoExtension.class)
class ProgramServiceTest {

    @Mock
    private ProgramRepository programRepository;

    @Mock
    private MediaService mediaService;

    @Mock
    private EntityImageValidator imageValidator;

    @InjectMocks
    private ProgramService programService;

    private Program program;

    @BeforeEach
    void setUp() {
        program = new Program();
        program.setId(1);
        program.setName("Computer Science");
        program.setCode("CS101");
        program.setDuration(4);
        program.setPhotoMediaId(10);
    }

    @Test
    void testSave() {
        Mockito.when(programRepository.save(any(Program.class))).thenReturn(program);
        
        Program saved = programService.save(program);
        
        assertNotNull(saved);
        assertEquals("Computer Science", saved.getName());
        Mockito.verify(programRepository, Mockito.times(1)).save(program);
    }

    @Test
    void testFindById() {
        Mockito.when(programRepository.findById(1)).thenReturn(Optional.of(program));
        
        Optional<Program> found = programService.findById(1);
        
        assertTrue(found.isPresent());
        assertEquals("CS101", found.get().getCode());
    }

    @Test
    void testFindAll() {
        PageRequest pageRequest = PageRequest.of(0, 10);
        Page<Program> page = new PageImpl<>(List.of(program));
        
        Mockito.when(programRepository.findAll(pageRequest)).thenReturn(page);
        
        Page<Program> result = programService.findAll(pageRequest);
        
        assertEquals(1, result.getTotalElements());
    }

    @Test
    void testFindByName() {
        PageRequest pageRequest = PageRequest.of(0, 10);
        Page<Program> page = new PageImpl<>(List.of(program));
        
        Mockito.when(programRepository.findByTerm(new CatalogueTerm("computer"), pageRequest)).thenReturn(page);
        
        Page<Program> result = programService.findByName("Computer", pageRequest);
        
        assertEquals(1, result.getTotalElements());
    }

    @Test
    void testExists() {
        Mockito.when(programRepository.existsById(1)).thenReturn(true);
        assertTrue(programService.exists(1));
    }

    @Test
    void testDelete() {
        Mockito.when(programRepository.findById(1)).thenReturn(Optional.of(program));
        Mockito.doNothing().when(programRepository).deleteById(1);
        
        programService.delete(1);
        
        Mockito.verify(programRepository, Mockito.times(1)).findById(1);
        Mockito.verify(programRepository, Mockito.times(1)).deleteById(1);
        Mockito.verify(mediaService, Mockito.times(1)).deleteByIdsAfterCommit(List.of(10));
        Mockito.verify(mediaService, Mockito.never()).deleteById(any());
    }

    @Test
    void testDeleteAlsoRemovesTheCoursesPhotosAfterTheProgramRow() {
        program.setCourses(new java.util.ArrayList<>(List.of(
                Course.builder().name("C1").photoMediaId(30).build(),
                Course.builder().name("C2").build(),
                Course.builder().name("C3").photoMediaId(31).build())));
        Mockito.when(programRepository.findById(1)).thenReturn(Optional.of(program));

        programService.delete(1);

        var order = Mockito.inOrder(programRepository, mediaService);
        order.verify(programRepository).deleteWishlistLinks(1);
        order.verify(programRepository).deleteById(1);
        order.verify(mediaService).deleteByIdsAfterCommit(java.util.Arrays.asList(10, 30, null, 31));
    }

    @Test
    void testDeleteNeverTouchesMediaWhenTheDeleteFails() {
        Mockito.when(programRepository.findById(1)).thenReturn(Optional.of(program));
        Mockito.doThrow(new org.springframework.dao.DataIntegrityViolationException("fk"))
                .when(programRepository).deleteById(1);

        assertThrows(org.springframework.dao.DataIntegrityViolationException.class,
                () -> programService.delete(1));

        Mockito.verify(mediaService, Mockito.never()).deleteByIdsAfterCommit(any());
    }

    @Test
    void testPatchReplacesPhotoMediaAndDeletesOld() {
        Program updates = Program.builder().name("New Name").photoMediaId(20).build();
        Mockito.when(programRepository.findById(1)).thenReturn(Optional.of(program));
        Mockito.when(programRepository.save(any(Program.class))).thenReturn(program);

        programService.patch(1, updates);

        assertEquals("New Name", program.getName());
        assertEquals(20, program.getPhotoMediaId());
        Mockito.verify(mediaService).deleteById(10);
    }

    @Test
    void testPatchWithARefusedPhotoKeepsEverythingAndDeletesNothing() {
        Program updates = Program.builder().photoMediaId(20).build();
        Mockito.when(programRepository.findById(1)).thenReturn(Optional.of(program));
        Mockito.doThrow(new com.bowe.meetstudent.exceptions.FieldValidationException("photoMediaId", "no"))
                .when(imageValidator).requireProgramPhoto(20, 10);

        assertThrows(com.bowe.meetstudent.exceptions.FieldValidationException.class, () -> programService.patch(1, updates));

        assertEquals(10, program.getPhotoMediaId());
        Mockito.verify(mediaService, Mockito.never()).deleteById(any());
        Mockito.verify(programRepository, Mockito.never()).save(any());
    }

    @Test
    void testSaveRefusedPhotoDoesNotSave() {
        Program created = Program.builder().name("P").photoMediaId(2).build();
        Mockito.doThrow(new com.bowe.meetstudent.exceptions.FieldValidationException("photoMediaId", "no"))
                .when(imageValidator).requireProgramTree(created);

        assertThrows(com.bowe.meetstudent.exceptions.FieldValidationException.class, () -> programService.save(created));

        Mockito.verify(programRepository, Mockito.never()).save(any());
    }

    @Test
    void testPatchWithSamePhotoMediaIdDoesNotDelete() {
        Program updates = Program.builder().photoMediaId(10).build();
        Mockito.when(programRepository.findById(1)).thenReturn(Optional.of(program));
        Mockito.when(programRepository.save(any(Program.class))).thenReturn(program);

        programService.patch(1, updates);

        Mockito.verify(mediaService, Mockito.never()).deleteById(any());
    }
}
