import { act, fireEvent, screen } from "@testing-library/react-native";
import type { ComponentProps } from "react";
import DateTimePicker from "react-native-ui-datepicker";

type CalendarProps = ComponentProps<typeof DateTimePicker>;
type Fiber = {
  type: unknown;
  memoizedProps: unknown;
  stateNode: unknown;
  child: Fiber | null;
  sibling: Fiber | null;
  return: Fiber | null;
};

// React Native Testing Library v14 exposes host elements only, and the library
// calendar is a composite component. Walk the rendered React tree to read its
// current props, so tests can drive its public selection callback.
export function calendarProps(): CalendarProps {
  let fiber = (screen.root?.unstable_fiber ?? null) as Fiber | null;
  while (fiber?.return) fiber = fiber.return;
  // React double-buffers fibers; a host instance can point into the previous
  // tree. The root's FiberRoot always references the committed (current) tree.
  const root = fiber?.stateNode as { current?: Fiber } | null | undefined;
  if (root?.current) fiber = root.current;
  const pending: Fiber[] = fiber ? [fiber] : [];
  while (pending.length) {
    const next = pending.pop()!;
    if (next.type === DateTimePicker)
      return next.memoizedProps as CalendarProps;
    if (next.sibling) pending.push(next.sibling);
    if (next.child) pending.push(next.child);
  }
  throw new Error("The calendar is not rendered.");
}

// The library types onChange per mode (single/range); tests pass mode-shaped
// payloads, as the calendar would.
export function emitCalendarChange(payload: Record<string, unknown>) {
  const onChange = calendarProps().onChange as
    ((value: Record<string, unknown>) => void) | undefined;
  onChange?.(payload);
}

// Exercise the library's public selection callback in longer finance flows.
// The date-picker tests separately exercise its real calendar buttons.
async function chooseSingleDate(label: string, date: string) {
  await act(async () => {
    await fireEvent.press(screen.getByRole("button", { name: label }));
  });
  await act(async () => {
    emitCalendarChange({ date: new Date(`${date}T12:00:00`) });
  });
}

export function chooseTransactionDate(date: string) {
  return chooseSingleDate("Choose transaction date", date);
}

export function chooseAccountOpeningDate(date: string) {
  return chooseSingleDate("Choose account opening date", date);
}

export async function chooseDateRange(from: string, to: string) {
  await act(async () => {
    await fireEvent.press(screen.getByRole("button", { name: /^Date range:/ }));
  });
  await act(async () => {
    emitCalendarChange({
      startDate: new Date(`${from}T12:00:00`),
      endDate: new Date(`${to}T12:00:00`)
    });
  });
  await act(async () => {
    await fireEvent.press(screen.getByRole("button", { name: "Apply" }));
  });
}
