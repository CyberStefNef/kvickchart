"""Python color boundary: CSS colors in, linear RGBA out."""

import math


def srgb_to_linear(v):
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def linear_color(value):
    """Convert #RGB, #RRGGBB or #RRGGBBAA to the library's linear RGBA tuple."""
    if isinstance(value, str):
        raw = value.removeprefix("#")
        if len(raw) in (3, 4):
            raw = "".join(c * 2 for c in raw)
        if not value.startswith("#") or len(raw) not in (6, 8):
            raise ValueError(
                f"Unknown color {value!r}. Use #RGB, #RRGGBB, #RRGGBBAA, rgb()/rgba(), "
                "a basic CSS color name such as 'red', or four RGBA channels"
            )
        channels = [int(raw[i : i + 2], 16) / 255 for i in range(0, len(raw), 2)]
        rgb = [srgb_to_linear(v) for v in channels[:3]]
        return tuple(rgb + [channels[3] if len(channels) == 4 else 1.0])
    try:
        channels = tuple(float(v) for v in value)
    except TypeError as error:
        raise TypeError(
            "Colors require a CSS color string or four linear RGBA channels"
        ) from error
    if len(channels) != 4 or any(
        not math.isfinite(v) or not 0 <= v <= 1 for v in channels
    ):
        raise ValueError("RGBA requires four finite channels in [0, 1]")
    return channels


def parse_color(value):
    if not isinstance(value, str):
        return list(linear_color(value))
    value = value.strip().lower()
    if len(value) > 512:
        raise ValueError("CSS color strings are limited to 512 characters")
    names = {
        "black": "#000000",
        "white": "#ffffff",
        "grey": "#808080",
        "gray": "#808080",
        "transparent": "#00000000",
        "red": "#ff0000",
        "green": "#008000",
        "blue": "#0000ff",
        "yellow": "#ffff00",
        "orange": "#ffa500",
        "purple": "#800080",
        "pink": "#ffc0cb",
        "lime": "#00ff00",
        "fuchsia": "#ff00ff",
        "magenta": "#ff00ff",
        "cyan": "#00ffff",
        "aqua": "#00ffff",
        "silver": "#c0c0c0",
        "maroon": "#800000",
        "olive": "#808000",
        "navy": "#000080",
        "teal": "#008080",
    }
    value = names.get(value, value)
    if value.startswith(("rgb(", "rgba(")):
        if not value.endswith(")"):
            raise ValueError("Expected a closing parenthesis in the color")
        parts = [float(v.strip()) for v in value[value.index("(") + 1 : -1].split(",")]
        if len(parts) not in (3, 4):
            raise ValueError("Expected RGB or RGBA color")
        out = [srgb_to_linear(v / 255) for v in parts[:3]]
        out.append(parts[3] if len(parts) == 4 else 1.0)
        if any(not math.isfinite(v) or not 0 <= v <= 1 for v in out):
            raise ValueError("Invalid RGBA color")
        return out
    return list(linear_color(value))
