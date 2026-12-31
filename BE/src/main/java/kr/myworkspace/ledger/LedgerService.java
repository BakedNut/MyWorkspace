package kr.myworkspace.ledger;

import java.util.HashSet;
import java.util.Set;
import java.util.stream.Stream;
import kr.myworkspace.common.document.DocumentStore;
import kr.myworkspace.common.error.ApiException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class LedgerService {
  final DocumentStore docs;

  LedgerService(DocumentStore docs) {
    this.docs = docs;
  }

  public Ledger read() {
    return docs.read("ledger", Ledger.class);
  }

  @Transactional
  public Ledger save(Ledger input) {
    for (int i = 0; i < input.months().size(); i++) {
      var month = input.months().get(i);
      ApiException.require(
          i == 0 || input.months().get(i - 1).month().isBefore(month.month()),
          "가계부 달은 겹치지 않게 순서대로 저장해야 합니다.");
      double hours = month.workHours();
      ApiException.require(
          hours >= 0 && hours <= 744 && hours * 2 == Math.rint(hours * 2),
          "근로 시간은 0~744시간, 30분 단위로 입력하세요.");
      ApiException.require(
          month.subscriptions().stream()
              .filter(s -> s.currency().equals("KRW") || s.currency().equals("JPY"))
              .allMatch(s -> s.amount().stripTrailingZeros().scale() <= 0),
          "원과 엔 금액은 정수로 입력하세요.");
      Set<String> ids = new HashSet<>();
      ApiException.require(
          Stream.of(
                  month.bills().stream().map(Ledger.Entry::id),
                  month.subscriptions().stream().map(Ledger.Subscription::id),
                  month.items().stream().map(Ledger.Item::id),
                  month.spendings().stream().map(Ledger.Spending::id))
              .flatMap(s -> s)
              .allMatch(ids::add),
          "항목 식별자가 중복됩니다.");
    }
    docs.write(docs.lock("ledger"), input);
    return input;
  }
}
