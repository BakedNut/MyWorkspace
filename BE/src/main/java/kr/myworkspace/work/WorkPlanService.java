package kr.myworkspace.work;

import java.time.LocalDate;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.util.HashSet;
import java.util.Set;
import kr.myworkspace.common.document.DocumentStore;
import kr.myworkspace.common.error.ApiException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class WorkPlanService {
  static final Set<String> TAGS = Set.of("mon-thu", "mon-fri", "semester", "special", "off-term");
  final DocumentStore docs;

  WorkPlanService(DocumentStore docs) {
    this.docs = docs;
  }

  public WorkPlans read() {
    return docs.read("work-plans", WorkPlans.class);
  }

  @Transactional
  public WorkPlans save(WorkPlans input) {
    Set<String> ids = new HashSet<>();
    for (var plan : input.plans()) {
      ApiException.require(ids.add(plan.id()), "계획 식별자가 중복됩니다.");
      ApiException.require(
          plan.name().codePoints().noneMatch(Character::isISOControl), "계획 이름을 줄바꿈 없이 입력하세요.");
      ApiException.require(!plan.start().isAfter(plan.end()), "마지막 주는 시작 주보다 늦어야 합니다.");
      ApiException.require(
          !plan.vacationStart().isBefore(plan.start()), "방학 시작 주는 계획 시작 주 이후로 정하세요.");
      Set<String> years = new HashSet<>();
      for (int y = plan.start().getYear(); y <= plan.end().getYear(); y++) years.add(String.valueOf(y));
      ApiException.require(
          plan.hourlyWages().keySet().equals(years)
              && plan.hourlyWages().values().stream().allMatch(w -> w > 0 && w <= 1_000_000),
          "계획 기간의 연도별 시급을 확인하세요.");
      ApiException.require(
          plan.totalHours() > 0 && plan.totalHours() <= 10_000 && halfHour(plan.totalHours()),
          "전체 가능 시간을 확인하세요.");
      ApiException.require(
          plan.semesterCap() > 0 && plan.semesterCap() <= 744 && halfHour(plan.semesterCap()),
          "학기 중 월 상한을 확인하세요.");
      var first = plan.months().getFirst().month();
      ApiException.require(
          YearMonth.from(plan.start()).equals(first)
              && YearMonth.from(plan.end()).equals(plan.months().getLast().month()),
          "계획 월이 기간과 맞지 않습니다.");
      for (int i = 0; i < plan.months().size(); i++) {
        var month = plan.months().get(i);
        ApiException.require(month.month().equals(first.plusMonths(i)), "계획 월은 연속해야 합니다.");
        ApiException.require(
            month.defaults().stream().allMatch(WorkPlanService::dayHours)
                && month.vacationDefaults().stream().allMatch(WorkPlanService::dayHours),
            "요일별 기본 시간을 확인하세요.");
        ApiException.require(
            month.weekTags().stream().allMatch(t -> t == null || TAGS.contains(t)), "주 분류를 확인하세요.");
      }
      var start = plan.start();
      var end = plan.end();
      plan.hours()
          .forEach(
              (key, value) -> {
                LocalDate date = date(key);
                ApiException.require(
                    date != null && !date.isBefore(start) && !date.isAfter(end),
                    "근로 날짜는 계획 기간 안에 지정하세요.");
                ApiException.require(dayHours(value), "근로 시간은 0~24시간, 30분 단위로 입력하세요.");
              });
    }
    docs.write(docs.lock("work-plans"), input);
    return input;
  }

  static boolean halfHour(double hours) {
    return hours * 2 == Math.rint(hours * 2);
  }

  static boolean dayHours(double hours) {
    return hours >= 0 && hours <= 24 && halfHour(hours);
  }

  static LocalDate date(String key) {
    try {
      return key.matches("\\d{4}-\\d{2}-\\d{2}") ? LocalDate.parse(key) : null;
    } catch (DateTimeParseException e) {
      return null;
    }
  }
}
