# ITL Gains

Which ITL Online 2026 charts are expected to add the most ranking points for an entrant.
This project is a prototype and not polished.
See further details in the page information section.

## Requirements

- uv (tested with 0.11)
- Node 22.18+
- [libparity](https://github.com/quvide/libparity) in the sibling directory 
`../libparity`

## Inputs

Place the ITL packs in data/songs like this

```
data/songs/ITL Online 2026/
...
```

## Commands

Download ITL scores, run the model, check js/python implementations:

```sh
ITL_COOKIE='<Cookie header>' ./itl.py fetch <year> [--missing]
./itl.py extract [year ...]
./itl.py data
./itl.py check
./itl.py serve [--port 8765]
```

The result is a static data bundle in `public/` that be can viewed or deployed with any HTTP server.

## License

AGPL-3.0-or-later, see [LICENSE](LICENSE).
