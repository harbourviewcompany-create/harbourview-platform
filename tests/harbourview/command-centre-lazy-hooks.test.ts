import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import React, { act, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import ts from 'typescript'

const source = readFileSync('components/dashboard/CommandCentre.tsx', 'utf8')
const pages = ['BankingDirectoryPage', 'PriceIntelligencePage', 'LogisticsDirectoryPage', 'JobsBoardPage', 'InsuranceDirectoryPage', 'LandedCostPage']

describe('lazy command pages transition without changing Hook order', () => {
  it.each(pages)('%s mounts its stateful content after data resolves', async (name) => {
    // Execute the production loader component with a controlled asynchronous
    // import. A real stateful child verifies the loader/content mount boundary.
    const start = source.indexOf(`const ${name} = React.memo(`)
    const end = source.indexOf(`\nfunction ${name}Content`, start)
    expect(start).toBeGreaterThan(-1)
    const loaderSource = source.slice(start, end).replace(/void import\('\.\/data\/[^']+'\)/g, 'void loadData()')
    const javascript = ts.transpileModule(`${loaderSource}\nreturn ${name}`, { fileName: 'loader.tsx', compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 } }).outputText
    let resolve!: (value: object) => void
    const pending = new Promise<object>(done => { resolve = done })
    let mounts = 0
    function Content() {
      const [value] = useState('Loaded content')
      useEffect(() => { mounts++ }, [])
      return React.createElement('button', null, value)
    }
    const Component = new Function('React', 'useState', 'useEffect', 'loadData', `${name}Content`, javascript)(React, useState, useEffect, () => pending, Content)
    const dom = parseHTML('<html><body><div id="root"></div></body></html>')
    vi.stubGlobal('window', dom.window)
    vi.stubGlobal('document', dom.document)
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const container = dom.document.getElementById('root')!
    const root = createRoot(container)
    try {
      await act(async () => root.render(React.createElement(Component, { country: { iso2: 'DE', label: 'Germany' }, region: '', role: '' })))
      expect(container.textContent).toContain('Loading…')
      expect(mounts).toBe(0)
      await act(async () => { resolve({}); await pending })
      expect(container.textContent).toBe('Loaded content')
      expect(mounts).toBe(1)
    } finally {
      await act(async () => root.unmount())
      vi.unstubAllGlobals()
    }
  })
})
