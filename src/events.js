export function createEmitter({ json = true, stream = process.stdout } = {}) {
  return function emit(event) {
    const payload = {
      time: new Date().toISOString(),
      ...event
    };

    if (json) {
      stream.write(`${JSON.stringify(payload)}\n`);
      return payload;
    }

    stream.write(`${payload.event || "event"} ${JSON.stringify(payload)}\n`);
    return payload;
  };
}

export function redact(value) {
  if (typeof value !== "string") {
    return value;
  }

  if (value.length <= 4) {
    return "[redacted]";
  }

  return `${value.slice(0, 2)}...[redacted]`;
}
