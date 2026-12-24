package kr.myworkspace.ledger;

import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/ledger")
class LedgerController {
  final LedgerService service;

  LedgerController(LedgerService service) {
    this.service = service;
  }

  @GetMapping
  Ledger get() {
    return service.read();
  }

  @PutMapping
  Ledger save(@Valid @RequestBody Ledger input) {
    return service.save(input);
  }
}
