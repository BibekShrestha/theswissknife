import { useRef, useState } from 'react'
import { describeError } from '../lib/errors'

interface Job<T> {
  inputs: readonly unknown[]
  running: boolean
  result: T | null
  error: string
}

const same = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]))

/**
 * A sub-tool's job, tied to the inputs it was started with: the file and
 * every option that shapes the output. Its result, error and running state
 * are reported only while `inputs` are still those, so changing the file or
 * an option hides them at once and a job that finishes late stays hidden.
 * Values are compared with Object.is — pass the File itself, since two files
 * can share a name and size — and a newer run replaces an older one.
 */
export function useJobResult<T>(inputs: readonly unknown[]) {
  const [job, setJob] = useState<Job<T> | null>(null)
  const latest = useRef(0)

  /** `work` is told whether a newer run has replaced it, so a long loop can stop. */
  async function run(work: (replaced: () => boolean) => Promise<T>) {
    const id = ++latest.current
    const replaced = () => latest.current !== id
    setJob({ inputs, running: true, result: null, error: '' })
    try {
      const result = await work(replaced)
      if (!replaced()) setJob({ inputs, running: false, result, error: '' })
    } catch (e) {
      if (!replaced()) setJob({ inputs, running: false, result: null, error: describeError(e) })
    }
  }

  const current = job && same(job.inputs, inputs) ? job : null
  return { run, running: current?.running ?? false, result: current?.result ?? null, error: current?.error ?? '' }
}
