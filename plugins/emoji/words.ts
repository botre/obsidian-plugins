/** Everyday words that the emoji keyword lists miss. */
export const SYNONYMS: Record<string, string> = {
  deadline: "⏰ ⌛ 📅",
  urgent: "🚨 ❗ ⚠️",
  success: "✅ 🏆 🎉",
  failure: "❌ 💔 👎",
  travel: "✈️ 🧳 🚗",
  greatest: "🐐 🏆 👑",
  win: "🏆 🥇 🎉",
  programming: "💻 🧑‍💻 ⌨️",
  launch: "🚀",
  ship: "🚀 📦",
  todo: "📝 ✅",
  done: "✅ 🏁",
  blocked: "🚧 ⛔",
  meeting: "📅 👥 🗣️",
  focus: "🎯 🧘",
  jiujitsu: "🥋 🤼",
  bjj: "🥋 🤼",
};

// A character, then its names.
const SYMBOL_LIST = `
→ right_arrow arrow to
← left_arrow arrow from
↑ up_arrow arrow
↓ down_arrow arrow
↔ both_arrow left_right
⇒ implies double_arrow
⇔ iff equivalent
↦ maps_to
≤ leq less_equal
≥ geq greater_equal
≠ neq not_equal
≈ approx almost_equal
≡ equiv identical congruent
± plus_minus pm
× times multiply
÷ divide
· dot cdot middle_dot
√ sqrt root
∞ infinity infty
∑ sum
∏ product prod
∫ integral int
∂ partial
∇ nabla gradient
∈ in_set element_of
∉ not_in_set
⊂ subset
∪ union cup_set
∩ intersection cap_set
∅ empty_set emptyset
∀ for_all forall
∃ exists
¬ negation not
∧ logical_and wedge
∨ logical_or vee
⊕ xor
∴ therefore
∵ because
∝ proportional
° degree
µ micro
α alpha
β beta
γ gamma
δ delta
ε epsilon
ζ zeta
η eta
θ theta
ι iota
κ kappa
λ lambda
μ mu
ν nu
ξ xi
π pi
ρ rho
σ sigma
τ tau
υ upsilon
φ phi
χ chi
ψ psi
ω omega
Γ capital_gamma
Δ capital_delta change
Θ capital_theta
Λ capital_lambda
Π capital_pi
Σ capital_sigma
Φ capital_phi
Ψ capital_psi
Ω capital_omega ohm
♭ flat
♯ sharp
♮ natural
½ half
⅓ third
¼ quarter
¾ three_quarters
⁰ superscript_0
¹ superscript_1
² superscript_2 squared
³ superscript_3 cubed
₀ subscript_0
₁ subscript_1
₂ subscript_2
₃ subscript_3
€ euro_sign
£ pound_sign
… ellipsis
• bullet
✓ check_symbol tick
✗ cross_symbol
★ star_filled
☆ star_outline
⌘ command cmd
⌥ option
⇧ shift
⌃ control
⏎ return
`;

export const SYMBOLS = SYMBOL_LIST.trim()
  .split("\n")
  .map((line): [string, string, string] => {
    const [symbol, ...names] = line.split(" ");
    return [symbol, names.join(" "), ""];
  });
