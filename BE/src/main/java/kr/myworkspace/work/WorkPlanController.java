package kr.myworkspace.work;

import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/work-plans")
class WorkPlanController {
  final WorkPlanService service;

  WorkPlanController(WorkPlanService service) {
    this.service = service;
  }

  @GetMapping
  WorkPlans get() {
    return service.read();
  }

  @PutMapping
  WorkPlans save(@Valid @RequestBody WorkPlans input) {
    return service.save(input);
  }
}
