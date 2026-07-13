export class FakeClock {
  private current: Date;

  constructor(initial: string | Date) {
    this.current = new Date(initial);
  }

  now(): Date {
    return new Date(this.current);
  }

  set(value: string | Date): void {
    this.current = new Date(value);
  }
}
