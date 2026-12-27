/**
 * Cell edits live only in the parsed rows, so anything that re-reads the
 * text would drop them. These run the real tool in a DOM to pin down what
 * happens to edits, and what a paste into the grid does.
 * @vitest-environment jsdom
 */
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CsvTool from './index'
import { clearSession } from './session'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

class NoResize {
  observe() {}
  disconnect() {}
  unobserve() {}
}

let root: Root
let host: HTMLDivElement
let confirmSpy: ReturnType<typeof vi.fn>

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))
const $ = <T extends Element = HTMLElement>(selector: string) => host.querySelector<T>(selector)
const button = (label: string) => $<HTMLButtonElement>(`button[aria-label="${label}"]`)!
const cell = (row: number, column: number) =>
  host.querySelectorAll('.csv-row')[row]?.querySelectorAll<HTMLElement>('[role="gridcell"]')[column]
/** Sample lives in the paste pane, which a loaded file folds away. */
async function loadSample() {
  if (!$('.csv-source')) await act(async () => button('Show the pasted text').click())
  await act(async () => byText('Sample').click())
}
const byText = (text: string) => Array.from(host.querySelectorAll('button')).find((b) => b.textContent === text)!
const toast = () => $('.shell-toast')!.textContent
const undo = async () => {
  await act(async () => byText('Undo').click())
  await settle()
}
const editsLabel = () => $('.csv-foot-edits')?.textContent ?? ''

function setValue(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

async function editCell(row: number, column: number, value: string) {
  await act(async () => {
    cell(row, column)!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  })
  const input = $<HTMLInputElement>('.csv-editor')!
  await act(async () => setValue(input, value))
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
}

function paste(target: EventTarget, text: string) {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { getData: () => text } })
  target.dispatchEvent(event)
  return event
}

beforeEach(async () => {
  vi.stubGlobal('ResizeObserver', NoResize)
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }))
  confirmSpy = vi.fn(() => false)
  vi.stubGlobal('confirm', confirmSpy)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<CsvTool />))
  await loadSample()
  await settle()
})

afterEach(() => {
  act(() => root.unmount())
  // The open file outlives the component; the next test starts without one.
  clearSession()
  host.remove()
  vi.unstubAllGlobals()
})

describe('CSV-1: edits and re-parsing', () => {
  it('asks before a parse option discards edits, and keeps them on cancel', async () => {
    await editCell(0, 1, 'Edited name')
    expect(editsLabel()).toBe('1 edit')

    await act(async () => $<HTMLButtonElement>('button[title="Parsing options"]')!.click())
    const trim = Array.from(host.querySelectorAll('label')).find((l) => l.textContent?.includes('Trim fields'))!
      .querySelector('input')!
    await act(async () => trim.click())
    await settle()
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(trim.checked).toBe(false)
    expect(cell(0, 1)!.textContent).toBe('Edited name')
    expect(editsLabel()).toBe('1 edit')

    confirmSpy.mockReturnValue(true)
    await act(async () => trim.click())
    await settle()
    expect(trim.checked).toBe(true)
    // The re-parse is honest about it: the edit is gone and so is the count.
    expect(cell(0, 1)!.textContent).toBe('Alvarez, Renata')
    expect(editsLabel()).toBe('')
  })

  it('asks before typing in the pasted text discards edits, and says the text lacks them', async () => {
    await editCell(0, 1, 'Edited name')
    await act(async () => button('Show the pasted text').click())
    expect($('.csv-source-edits')?.textContent).toMatch(/1 cell edit/)

    const textarea = $<HTMLTextAreaElement>('textarea')!
    await act(async () => setValue(textarea, `${textarea.value}\n9,x`))
    await settle()
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(cell(0, 1)!.textContent).toBe('Edited name')
  })

  it('asks before Sample discards edits', async () => {
    await editCell(0, 1, 'Edited name')
    await loadSample()
    await settle()
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(cell(0, 1)!.textContent).toBe('Edited name')
  })
})

describe('CSV-11: no-op edits', () => {
  it('does not count leaving a cell unchanged', async () => {
    await editCell(0, 1, 'Alvarez, Renata')
    expect(editsLabel()).toBe('')
  })
})

describe('CSV-4: paste while the grid has focus', () => {
  it('leaves the file alone', async () => {
    const grid = $('[role="grid"]')!
    let event!: Event
    await act(async () => {
      event = paste(cell(0, 0)!, 'x,y\n1,2')
    })
    await settle()
    expect(event.defaultPrevented).toBe(false)
    expect(grid.isConnected && cell(0, 1)!.textContent).toBe('Alvarez, Renata')
  })

  it('asks before a paste elsewhere discards edits', async () => {
    await editCell(0, 1, 'Edited name')
    await act(async () => {
      paste(document.body, 'x,y\n1,2')
    })
    await settle()
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(cell(0, 1)!.textContent).toBe('Edited name')
  })
})

describe('CSV-8: the keyboard cursor is exposed to assistive tech', () => {
  it('points aria-activedescendant at the selected cell', async () => {
    await act(async () => {
      cell(1, 2)!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    })
    const grid = $('[role="grid"]')!
    const id = grid.getAttribute('aria-activedescendant')
    expect(id).toBeTruthy()
    const active = document.getElementById(id!)!
    expect(active).toBe(cell(1, 2))
    expect(active.getAttribute('aria-selected')).toBe('true')

    await act(async () => {
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    })
    expect(document.getElementById(grid.getAttribute('aria-activedescendant')!)).toBe(cell(2, 2))
  })
})

describe('cell edits by keyboard', () => {
  const focusedCell = () => document.getElementById($('[role="grid"]')!.getAttribute('aria-activedescendant') ?? '')
  const press = (target: Element, key: string) =>
    act(async () => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    })
  const select = (row: number, column: number) =>
    act(async () => {
      cell(row, column)!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    })

  it('Enter saves once, gives the focus back to the grid and moves down a row', async () => {
    const grid = $('[role="grid"]')!
    await select(1, 1)
    await press(grid, 'Enter')
    const input = $<HTMLInputElement>('.csv-editor')!
    expect(document.activeElement).toBe(input)
    await act(async () => setValue(input, 'Edited'))
    await press(input, 'Enter')
    expect(editsLabel()).toBe('1 edit')
    expect(document.activeElement).toBe(grid)
    expect(focusedCell()).toBe(cell(2, 1))
    await press(grid, 'ArrowDown')
    expect(focusedCell()).toBe(cell(3, 1))
  })

  it('Escape drops the change, keeps the cell and gives the focus back', async () => {
    const grid = $('[role="grid"]')!
    await select(1, 1)
    await press(grid, 'Enter')
    const input = $<HTMLInputElement>('.csv-editor')!
    await act(async () => setValue(input, 'Edited'))
    await press(input, 'Escape')
    expect(cell(1, 1)!.textContent).toBe('Nikhil Bhatt')
    expect(editsLabel()).toBe('')
    expect(document.activeElement).toBe(grid)
    expect(focusedCell()).toBe(cell(1, 1))
  })

  it('lands on the next row even when the edit moves its own row away', async () => {
    const byName = Array.from(host.querySelectorAll<HTMLButtonElement>('.csv-head-cell button')).find((b) =>
      b.textContent?.includes('name'),
    )!
    await act(async () => byName.click())
    const second = cell(1, 1)!.textContent
    await select(0, 1)
    await editCell(0, 1, 'zzz')
    expect(focusedCell()?.textContent).toBe(second)
    expect(focusedCell()).toBe(cell(0, 1))
  })
})

describe('leaving the tool', () => {
  const reopen = async () => {
    await act(async () => root.unmount())
    root = createRoot(host)
    await act(async () => root.render(<StrictMode><CsvTool /></StrictMode>))
    await settle()
  }
  const reloadPrompts = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

  it('keeps the file, the edits and the view for when it is opened again', async () => {
    await editCell(0, 1, 'Edited name')
    await act(async () => setValue($<HTMLInputElement>('input[aria-label="Search rows"]')!, 'edited'))
    await settle()
    await reopen()
    expect($<HTMLInputElement>('input[aria-label="Search rows"]')!.value).toBe('edited')
    expect(host.querySelectorAll('.csv-body .csv-row')).toHaveLength(1)
    expect(cell(0, 1)!.textContent).toBe('Edited name')
    expect(editsLabel()).toBe('1 edit')
    // Edits are still asked about, not silently re-parsed away.
    await loadSample()
    expect(confirmSpy).toHaveBeenCalledTimes(1)
  })

  it('asks before a reload while there are edits, also from another tool', async () => {
    expect(reloadPrompts()).toBe(false)
    await editCell(0, 1, 'Edited name')
    expect(reloadPrompts()).toBe(true)
    await act(async () => root.unmount())
    expect(reloadPrompts()).toBe(true)
  })

  describe('after a download', () => {
    let saved: Blob[]
    beforeEach(() => {
      saved = []
      URL.createObjectURL = vi.fn((blob: Blob) => (saved.push(blob), 'blob:x')) as typeof URL.createObjectURL
      URL.revokeObjectURL = vi.fn()
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    })
    const download = () => act(async () => button('Download the rows on screen').click())
    const search = async (value: string) => {
      await act(async () => setValue($<HTMLInputElement>('input[aria-label="Search rows"]')!, value))
      await settle()
    }

    it('stops asking once every row is saved, until the next edit', async () => {
      await editCell(0, 1, 'Edited name')
      const byName = Array.from(host.querySelectorAll<HTMLButtonElement>('.csv-head-cell button')).find((b) =>
        b.textContent?.includes('name'),
      )!
      await act(async () => byName.click())
      await download()
      expect(saved).toHaveLength(1)
      expect(reloadPrompts()).toBe(false)
      // The text still lacks the edit, so the count and the re-parse question stay.
      expect(editsLabel()).toBe('1 edit')
      await loadSample()
      expect(confirmSpy).toHaveBeenCalledTimes(1)

      await editCell(0, 1, 'Edited again')
      expect(reloadPrompts()).toBe(true)
    })

    it('still asks when a search or a copy left rows unsaved', async () => {
      await editCell(0, 1, 'Edited name')
      await search('bhatt')
      await download()
      expect(saved).toHaveLength(1)
      expect(reloadPrompts()).toBe(true)
      await search('')
      const writeText = vi.fn(async () => {})
      Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
      await act(async () => button('Copy the rows on screen').click())
      expect(writeText).toHaveBeenCalledTimes(1)
      expect(reloadPrompts()).toBe(true)
    })
  })

  it('stops asking once the edits were discarded', async () => {
    await editCell(0, 1, 'Edited name')
    confirmSpy.mockReturnValue(true)
    await loadSample()
    await settle()
    expect(reloadPrompts()).toBe(false)
  })

  it('Clear lets go of all of it', async () => {
    await editCell(0, 1, 'Edited name')
    await act(async () => button('Show the pasted text').click())
    confirmSpy.mockReturnValue(true)
    await act(async () => button('Clear').click())
    await settle()
    expect(reloadPrompts()).toBe(false)
    await act(async () => { await new Promise((resolve) => requestAnimationFrame(resolve)) })
    expect(document.activeElement).toBe($('textarea'))
    await reopen()
    expect($('[role="grid"]')).toBeNull()
    expect($<HTMLTextAreaElement>('textarea')!.value).toBe('')
    // The same text again is read again, without the edit.
    await loadSample()
    await settle()
    expect(cell(0, 1)!.textContent).toBe('Alvarez, Renata')
  })
})

it('discarding edits by reloading the same text really drops them', async () => {
  await editCell(0, 1, 'Edited name')
  confirmSpy.mockReturnValue(true)
  await loadSample()
  await settle()
  expect(cell(0, 1)!.textContent).toBe('Alvarez, Renata')
  expect(editsLabel()).toBe('')
})

describe('undo', () => {
  it('brings the file, its edits and the view back after Clear and after Sample', async () => {
    confirmSpy.mockReturnValue(true)
    await act(async () => { paste(document.body, 'x,y\n1,2\n3,4') })
    await settle()
    // Only the untouched sample was replaced.
    expect(byText('Undo')).toBeUndefined()
    await editCell(0, 1, 'mine')
    await act(async () => setValue($<HTMLInputElement>('input[aria-label="Search rows"]')!, 'mine'))
    await settle()

    await act(async () => button('Show the pasted text').click())
    await act(async () => button('Clear').click())
    await settle()
    expect(toast()).toContain('Input cleared')
    expect($('[role="grid"]')).toBeNull()
    await undo()
    expect(cell(0, 1)!.textContent).toBe('mine')
    expect(editsLabel()).toBe('1 edit')
    expect($<HTMLInputElement>('input[aria-label="Search rows"]')!.value).toBe('mine')

    await loadSample()
    await settle()
    expect(toast()).toContain('Sample loaded')
    await undo()
    expect(cell(0, 1)!.textContent).toBe('mine')
    expect(editsLabel()).toBe('1 edit')
  })

  it('is withdrawn by the next edit', async () => {
    await act(async () => { paste(document.body, 'x,y\n1,2') })
    await settle()
    await loadSample()
    await settle()
    expect(byText('Undo')).toBeDefined()
    await editCell(0, 1, 'newer')
    expect(byText('Undo')).toBeUndefined()
  })

  it('takes cell edits back one at a time, by button and by Cmd+Z in the grid', async () => {
    await editCell(0, 1, 'one')
    await editCell(1, 1, 'two')
    await act(async () => {
      $('[role="grid"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true }))
    })
    expect(cell(1, 1)!.textContent).toBe('Nikhil Bhatt')
    expect(editsLabel()).toBe('1 edit')
    await act(async () => byText('Undo edit').click())
    expect(cell(0, 1)!.textContent).toBe('Alvarez, Renata')
    expect(editsLabel()).toBe('')
    // Nothing is left to lose, so a reload does not ask.
    expect(window.dispatchEvent(new Event('beforeunload', { cancelable: true }))).toBe(true)
  })
})

describe('the paste pane', () => {
  it('stays open while a CSV is being typed, with the grid below', async () => {
    await act(async () => button('Show the pasted text').click())
    await act(async () => button('Clear').click())
    await settle()
    await act(async () => setValue($<HTMLTextAreaElement>('textarea')!, 'n'))
    await settle()
    expect($('[role="grid"]')).not.toBeNull()
    expect($<HTMLTextAreaElement>('textarea')!.value).toBe('n')
  })

  it('lets a paste replace the untouched sample, not text of your own', async () => {
    await act(async () => button('Show the pasted text').click())
    const area = $<HTMLTextAreaElement>('textarea')!
    area.setSelectionRange(0, 0)
    paste(area, 'a,b')
    expect([area.selectionStart, area.selectionEnd]).toEqual([0, area.value.length])
    await act(async () => setValue(area, 'a,b\n1,2'))
    area.setSelectionRange(0, 0)
    paste(area, 'c')
    expect(area.selectionEnd).toBe(0)
  })
})
