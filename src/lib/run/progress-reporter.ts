/**
 * The progress reporter a run's Playwright pass loads: one line per event on stdout, read by output.ts on the host
 * and, for the sandbox's pass, by src/lib/sandbox/progress.ts as untrusted data (TFP-230).
 */
export function buildProgressReporterSource() {
    return `class MrOnionProgressReporter {
  emit(event) {
    process.stdout.write('MRONION_PROGRESS ' + JSON.stringify(event) + '\\n');
  }

  onBegin(config, suite) {
        const tests = suite.allTests().map((test) => ({ id: test.id, title: test.title }));
        this.emit({ type: 'begin', total: tests.length, tests });
  }

  onTestBegin(test) {
    this.emit({ type: 'test-begin', id: test.id, title: test.title });
  }

  onTestEnd(test, result) {
        this.emit({ type: 'test-end', id: test.id, title: test.title, status: result.status, duration: result.duration });
  }
}

module.exports = MrOnionProgressReporter;
`;
}
