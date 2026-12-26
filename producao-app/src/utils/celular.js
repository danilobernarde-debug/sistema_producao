// Máscara 00 0 0000-0000 (se colarem o número com o 55 do país, ele é retirado)
export function mascaraCelular(valor) {
  let n = valor.replace(/\D/g, '')
  if (n.length > 11 && n.startsWith('55')) n = n.slice(2)
  n = n.slice(0, 11)
  let texto = n.slice(0, 2)
  if (n.length > 2) texto += ' ' + n.slice(2, 3)
  if (n.length > 3) texto += ' ' + n.slice(3, 7)
  if (n.length > 7) texto += '-' + n.slice(7)
  return texto
}
