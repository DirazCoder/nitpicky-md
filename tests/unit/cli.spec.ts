import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

// the cli, exercised in-process: the module calls main() at import time, so
// each case sets process.argv, resets the module registry, and imports it
// fresh. process.exit throws a sentinel; stdout/stderr writes are captured.

class ExitError extends Error {
  constructor(readonly code: number) {
    super(`exit ${code}`)
  }
}

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '../..')
const work = join(root, 'tests/fixtures/cli-tmp')
const fixtures = join(root, 'node_modules')

let stdout: string[]
let stderr: string[]
let exitCode: number | undefined
let exitSpy: ReturnType<typeof vi.spyOn>
let outSpy: ReturnType<typeof vi.spyOn>
let errSpy: ReturnType<typeof vi.spyOn>

async function runCli(args: string[]): Promise<void> {
  vi.resetModules()
  process.argv = ['node', 'nitpicky-md', ...args]
  await import('../../src/cli/main')
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

// main() discards runCheck's promise (`void`); with exit mocked to throw,
// its rejections are test artifacts, so swallow them
const swallowRejection = (err: unknown): void => {
  if (!(err instanceof ExitError)) throw err
}

beforeAll(() => {
  process.on('unhandledRejection', swallowRejection)
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  // fixture engine packages for the loader's non-builtin branches; they live
  // in node_modules for the duration of the run (a later npm install wipes
  // them) and are resolvable through createRequire from the project cwd
  const pkgs: Record<string, string> = {
    'eng-null': 'exports.markdownit = function () {}',
    // needs `new`: the callable path throws, the constructor path works
    'eng-ctor':
      'module.exports = function E() {\n  if (!new.target) throw new Error("needs new")\n  this.render = (md) => "<p>" + md + "</p>"\n}',
    // neither callable nor constructible: loading fails with the wrapped error
    'eng-bad': 'module.exports = { notCallable: true }',
    'eng-obj': "module.exports = { render: (md) => '<p>' + md.replace(/\n$/, '') + '</p>' }",
    'eng-throw-string': "throw 'boom'",
    // no default export and no marked/micromark callable: the loader falls
    // through to the namespace object itself, which can't render either
    'eng-no-default': 'module.exports = null',
  }
  for (const [name, code] of Object.entries(pkgs)) {
    const dir = join(fixtures, name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({ name, version: '1.0.0', main: 'index.js' }),
    )
    writeFileSync(join(dir, 'index.js'), `${code}\n`)
  }
})

afterAll(() => {
  process.off('unhandledRejection', swallowRejection)
  rmSync(work, { recursive: true, force: true })
  for (const name of [
    'eng-null',
    'eng-ctor',
    'eng-bad',
    'eng-marked',
    'eng-obj',
    'eng-throw-string',
    'eng-no-default',
  ]) {
    rmSync(join(fixtures, name), { recursive: true, force: true })
  }
})

beforeEach(() => {
  stdout = []
  stderr = []
  exitCode = undefined
  process.exitCode = undefined
  outSpy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
    stdout.push(String(chunk))
    return true
  })
  errSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
    stderr.push(String(chunk))
    return true
  })
  exitSpy = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    exitCode = code ?? 0
    process.exitCode = code ?? 0
    throw new ExitError(code ?? 0)
  }) as never)
})

afterEach(() => {
  outSpy.mockRestore()
  errSpy.mockRestore()
  exitSpy.mockRestore()
})

describe('cli', () => {
  it('prints usage with --help and exits 0', async () => {
    await runCli(['--help']).catch(() => {})
    expect(stdout.join('')).toContain('usage:')
    expect(exitCode).toBe(0)
  })

  it('rejects unknown commands', async () => {
    await runCli(['frobnicate']).catch(() => {})
    expect(stderr.join('')).toContain('unknown command: frobnicate')
    expect(exitCode).toBe(2)
  })

  it('renders a file to html', async () => {
    writeFileSync(join(work, 'ok.md'), '# hi\n')
    await runCli(['render', join(work, 'ok.md')])
    expect(stdout.join('')).toContain('<h1>hi</h1>')
    expect(exitCode).toBeUndefined()
  })

  it('renders with the gfm dialect', async () => {
    writeFileSync(join(work, 'gfm.md'), '~~s~~\n')
    await runCli(['render', join(work, 'gfm.md'), '--gfm'])
    expect(stdout.join('')).toContain('<del>s</del>')
  })

  it('prints the ast as json', async () => {
    writeFileSync(join(work, 'ok.md'), '# hi\n')
    await runCli(['ast', join(work, 'ok.md')])
    const parsed = JSON.parse(stdout.join('')) as { type: string }
    expect(parsed.type).toBe('document')
  })

  it('fails on unreadable files', async () => {
    await runCli(['render', join(work, 'missing.md')]).catch(() => {})
    expect(stderr.join('')).toContain(`can't read ${join(work, 'missing.md')}`)
    expect(exitCode).toBe(2)
  })

  it('analyze prints diagnostics and exits 1 on errors', async () => {
    writeFileSync(join(work, 'bad.md'), '#Heading\n')
    await runCli(['analyze', join(work, 'bad.md')]).catch(() => {})
    const out = stdout.join('')
    expect(out).toContain('atx-missing-space')
    expect(process.exitCode).toBe(1)
  })

  it('analyze exits 0 with no diagnostics', async () => {
    writeFileSync(join(work, 'good.md'), 'all fine\n')
    await runCli(['analyze', join(work, 'good.md')])
    expect(stdout.join('')).toContain('no near-miss diagnostics')
    expect(exitCode).toBeUndefined()
  })

  it('explain needs file:line:column', async () => {
    await runCli(['explain', join(work, 'ok.md')]).catch(() => {})
    expect(stderr.join('')).toContain('explain needs file.md:line:column')
    expect(exitCode).toBe(2)
  })

  it('explain fails on unreadable files', async () => {
    await runCli(['explain', `${join(work, 'missing.md')}:1:1`]).catch(() => {})
    expect(stderr.join('')).toContain(`can't read ${join(work, 'missing.md')}`)
    expect(exitCode).toBe(2)
  })

  it('explain prints the formatted explanation', async () => {
    writeFileSync(join(work, 'why.md'), 'plain text here\n')
    await runCli(['explain', `${join(work, 'why.md')}:1:7`])
    const out = stdout.join('')
    expect(out).toContain('1:7 (offset 6)')
    expect(out).toContain('plain text')
  })

  it('check needs a target', async () => {
    await runCli(['check']).catch(() => {})
    await wait(20)
    expect(stderr.join('')).toContain('check needs a file or directory')
    expect(exitCode).toBe(2)
  })

  it('check fails on unknown engines', async () => {
    writeFileSync(join(work, 'a.md'), 'x\n')
    await runCli(['check', work, '--targets', 'commonmark,no-such-engine']).catch(() => {})
    await wait(50)
    expect(stderr.join('')).toContain(`can't load engine "no-such-engine"`)
    expect(exitCode).toBe(2)
  })

  it('check needs at least two targets', async () => {
    writeFileSync(join(work, 'a.md'), 'x\n')
    await runCli(['check', work, '--targets', 'commonmark']).catch(() => {})
    await wait(20)
    expect(stderr.join('')).toContain('check needs at least two targets')
    expect(exitCode).toBe(2)
  })

  it('check walks a directory for markdown files only', async () => {
    const walk = join(work, 'walk')
    rmSync(walk, { recursive: true, force: true })
    mkdirSync(join(walk, 'sub'), { recursive: true })
    mkdirSync(join(walk, 'node_modules'), { recursive: true })
    writeFileSync(join(walk, 'one.md'), 'x\n')
    writeFileSync(join(walk, 'two.markdown'), 'y\n')
    writeFileSync(join(walk, 'skip.txt'), 'z\n')
    writeFileSync(join(walk, 'node_modules', 'ignored.md'), 'x\n')
    writeFileSync(join(walk, 'sub', 'three.md'), 'www.example.com\n')
    await runCli(['check', walk, '--targets', 'commonmark,gfm'])
    await wait(50)
    // only three.md diverges (the www link); agreeing files stay silent,
    // and the walk found exactly the three markdown files
    const out = stdout.join('')
    expect(out).toContain('three.md')
    expect(out).toContain('www.example.com')
    expect(out).not.toContain('ignored.md')
    expect(out).not.toContain('skip.txt')
    expect(out).toContain('2 divergence(s) across 3 file(s)')
    expect(exitCode).toBeUndefined()
  })

  it('check on a missing path fails', async () => {
    await runCli(['check', join(work, 'nope')]).catch(() => {})
    await wait(20)
    expect(stderr.join('')).toContain('no such file or directory')
    expect(exitCode).toBe(2)
  })

  it('check --fail-on-diff exits 1', async () => {
    writeFileSync(join(work, 'www.md'), 'www.example.com\n')
    await runCli([
      'check',
      join(work, 'www.md'),
      '--targets',
      'commonmark,gfm',
      '--fail-on-diff',
    ]).catch(() => {})
    await wait(50)
    expect(stdout.join('')).toContain('divergence')
    expect(exitCode).toBe(1)
  })

  it('check reports zero divergence when engines agree', async () => {
    writeFileSync(join(work, 'plain.md'), 'plain paragraph\n')
    await runCli(['check', join(work, 'plain.md'), '--targets', 'commonmark,gfm'])
    await wait(50)
    expect(stdout.join('')).toContain('no divergence across 1 file(s) and 2 targets')
  })

  it('check loads installed engines (marked, markdown-it, micromark styles)', async () => {
    writeFileSync(join(work, 'plain.md'), 'plain paragraph\n')
    await runCli([
      'check',
      join(work, 'plain.md'),
      '--targets',
      'commonmark,marked,markdown-it,micromark',
    ])
    await wait(150)
    // all four engines render the same paragraph: no divergence
    const out = stdout.join('')
    expect(out).toContain('no divergence across 1 file(s) and 4 targets')
  })

  it('check skips a markdownit-only module and an empty --targets entry', async () => {
    writeFileSync(join(work, 'plain.md'), 'plain paragraph\n')
    // eng-null exposes only mod.markdownit: skipped as an engine; the empty
    // name between commas is ignored; still 2+ targets left
    await runCli(['check', join(work, 'plain.md'), '--targets', 'commonmark,,eng-null,gfm'])
    await wait(50)
    const out = stdout.join('')
    expect(out).toContain('no divergence across 1 file(s) and 2 targets')
  })

  it('an empty argv has no command', async () => {
    await runCli([]).catch(() => {})
    expect(stderr.join('')).toContain('unknown command: ')
    expect(exitCode).toBe(2)
  })

  it('analyze fails on an unreadable file', async () => {
    await runCli(['analyze', join(work, 'missing.md')]).catch(() => {})
    expect(stderr.join('')).toContain(`can't read ${join(work, 'missing.md')}`)
    expect(exitCode).toBe(2)
  })

  it('analyze with no file path fails', async () => {
    await runCli(['analyze']).catch(() => {})
    expect(stderr.join('')).toContain(`can't read :`)
    expect(exitCode).toBe(2)
  })

  it('analyze with only warnings exits 0', async () => {
    writeFileSync(join(work, 'warn.md'), 'a **b\n')
    await runCli(['analyze', join(work, 'warn.md')])
    expect(stdout.join('')).toContain('emphasis-unclosed')
    expect(process.exitCode).toBe(0)
  })

  it('render with no file path fails', async () => {
    await runCli(['render']).catch(() => {})
    expect(stderr.join('')).toContain(`can't read :`)
    expect(exitCode).toBe(2)
  })

  it('check with --targets as the last argument has no engines', async () => {
    writeFileSync(join(work, 'plain.md'), 'plain paragraph\n')
    await runCli(['check', join(work, 'plain.md'), '--targets']).catch(() => {})
    await wait(20)
    expect(stderr.join('')).toContain('check needs at least two targets')
    expect(exitCode).toBe(2)
  })

  it('check reports divergences without spans for html-only engines', async () => {
    writeFileSync(join(work, 'strike.md'), '~~s~~ www.example.com\n')
    await runCli(['check', join(work, 'strike.md'), '--targets', 'commonmark,marked'])
    await wait(100)
    // markdown-it has no token spans: the divergence line has no [x..y) range
    const lines = stdout.join('').split('\n')
    expect(lines.some((l) => l.includes('vs marked') && !l.includes('..'))).toBe(true)
  })

  it('check prints the source range when our tokens carry spans', async () => {
    writeFileSync(join(work, 'strike.md'), '~~s~~\n')
    await runCli(['check', join(work, 'strike.md'), '--targets', 'commonmark,gfm'])
    await wait(50)
    // both profiles are ours, so the <del> divergence is mapped back to
    // the strikethrough text range in the source
    const out = stdout.join('')
    expect(out).toContain('other engine renders <del>')
    expect(out).toMatch(/\[\d+\.\.\d+\)/)
  })

  it('check rejects a module with no usable export shape', async () => {
    writeFileSync(join(work, 'plain.md'), 'plain paragraph\n')
    await runCli(['check', join(work, 'plain.md'), '--targets', 'commonmark,eng-no-default']).catch(
      () => {},
    )
    await wait(50)
    // the loader fell through to the namespace object, could neither call
    // nor construct it, and gave up with the explanatory error
    expect(stderr.join('')).toContain(`can't load engine "eng-no-default"`)
    expect(stderr.join('')).toContain(
      `can't build a (markdown: string) => string engine from eng-no-default`,
    )
    expect(exitCode).toBe(2)
  })

  it('check loads a constructor-style engine and rejects an unusable one', async () => {
    writeFileSync(join(work, 'plain.md'), 'plain paragraph\n')
    await runCli(['check', join(work, 'plain.md'), '--targets', 'commonmark,eng-ctor'])
    await wait(50)
    expect(stdout.join('')).toContain('no divergence across 1 file(s) and 2 targets')

    stderr = []
    exitCode = undefined
    await runCli(['check', join(work, 'plain.md'), '--targets', 'commonmark,eng-bad']).catch(
      () => {},
    )
    await wait(50)
    expect(stderr.join('')).toContain(`can't load engine "eng-bad"`)
    expect(exitCode).toBe(2)
  })

  it('a non-Error throw from a module still formats', async () => {
    writeFileSync(join(work, 'plain.md'), 'plain paragraph\n')
    await runCli([
      'check',
      join(work, 'plain.md'),
      '--targets',
      'commonmark,eng-throw-string',
    ]).catch(() => {})
    await wait(50)
    expect(stderr.join('')).toContain(`can't load engine "eng-throw-string"`)
    expect(stderr.join('')).toContain('boom')
    expect(exitCode).toBe(2)
  })
})
