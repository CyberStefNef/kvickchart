import type { ThemeRegistrationRaw } from "shiki";

/** Code colours from the site palette: red keywords, green strings, blue names, purple constants. */
function theme(name: string, type: "light" | "dark", color: {
  text: string; quiet: string; keyword: string; string: string; name: string; constant: string;
}): ThemeRegistrationRaw {
  const rule = (scope: string[], foreground: string) => ({ scope, settings: { foreground } });
  return {
    name,
    type,
    colors: { "editor.foreground": color.text, "editor.background": "#00000000" },
    settings: [
      { settings: { foreground: color.text } },
      rule(["comment", "punctuation.definition.comment"], color.quiet),
      rule(["keyword", "storage", "keyword.operator.expression", "keyword.operator.new"], color.keyword),
      rule(["keyword.operator"], color.text),
      rule(["string", "punctuation.definition.string", "string.unquoted.argument"], color.string),
      rule(["entity.name.function", "support.function", "entity.name.type", "entity.name.tag", "support.class", "support.type.primitive"], color.name),
      rule(["constant", "variable.parameter.function-call", "entity.other.attribute-name", "constant.other.option"], color.constant),
    ],
  };
}

export const codeThemes = {
  light: theme("kvick-light", "light", {
    text: "#17283a", quiet: "#66705f", keyword: "#a5301f", string: "#34682a", name: "#0a5f77", constant: "#424b9b",
  }),
  dark: theme("kvick-dark", "dark", {
    text: "#f6ecd2", quiet: "#9aa39b", keyword: "#f58b78", string: "#9bcb8c", name: "#6fc6de", constant: "#b0b8f2",
  }),
};
