# kvickchart-python-native

The Python binding of [`packages/native-css`](../native-css/README.md), for `Chart.save()`,
`Chart.to_bytes()`, `NativeRenderer`, and windows. It is a private module inside the `kvickchart` wheel
and not published by itself.

```sh
python scripts/build-python-native.py   # a wheel in dist/python
```

One wheel works for all CPython versions from 3.10 on. Drawing releases the GIL. A window runs in a
process of its own, so that `show()` returns at once.
