"""Typed IDs using the core API's names and string identity semantics."""

class _Id(str):
    def __new__(cls, value: str):
        if not isinstance(value, str) or not value:
            raise ValueError('IDs must be nonempty strings')
        return super().__new__(cls, value)


class XAxisId(_Id):
    pass


class YAxisId(_Id):
    pass


AxisId = XAxisId | YAxisId


class PaneId(_Id):
    pass


class SeriesId(_Id):
    pass
