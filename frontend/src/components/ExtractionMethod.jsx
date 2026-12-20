import React from 'react'

export default function ExtractionMethod({method, setMethod, busy}) {
  return (
    <>
      <label style={{display:'block', marginBottom:12, fontSize:13}}>
        Extraction method{' '}
        <select value={method} disabled={busy} onChange={e => setMethod(e.target.value)}>
          <option value="hybrid">Hybrid · local reading + AI</option>
          <option value="direct">Direct AI · send original file</option>
        </select>
      </label>
      <p style={{fontSize:12, color:'var(--text-muted)'}}>
        {method === 'direct' ? 'Sends the entire file to configured providers. Requires file support.'
          : 'Sends extracted text and PDF page images to configured providers.'}
      </p>
    </>
  )
}
