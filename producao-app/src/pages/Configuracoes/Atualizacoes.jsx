import { useNavigate } from 'react-router-dom'

// Cada entrada é uma versão publicada. Mais recente primeiro.
// Ao fazer uma mudança relevante no sistema, adicionar uma entrada nova aqui.
const VERSOES = [
  {
    versao: 'bae3ea1',
    data: '2026-12-31',
    resumo: 'Entrar no site não derruba mais o login do app de campo',
    itens: [
      'Quando o site recusa a entrada (perfil Encarregado ou usuário desativado), encerra só aquele navegador, e não os outros aparelhos da pessoa',
    ],
  },
  {
    versao: '23b2575',
    data: '2026-12-30',
    resumo: 'Placa do lançamento conferida no cadastro do Frotas',
    itens: [
      'Ao salvar um lançamento, a placa precisa existir no Frotas (veículo ativo, em oficina ou parado). Veículo novo tem de ser cadastrado lá antes',
    ],
  },
  {
    versao: 'f8f29c9',
    data: '2026-12-30',
    resumo: 'Aprovação do campo: um lançamento por OS ou obra e correção completa',
    itens: [
      'No C&M Gurupi a OS ou a obra voltou para a identificação do lançamento (uma ou outra). Um turno do app com várias gera um lançamento para cada uma',
      'Lançamento vindo do app de campo não pode ser editado. Ao excluir, saem todos os do mesmo turno e ele volta para Pendentes',
      '"Corrigir" na aprovação agora altera data, equipe, encarregado, colaboradores e atividades, inclusive incluir',
      'Na aprovação, ícone de foto em cada atividade e colaboradores agrupados por equipe',
    ],
  },
  {
    versao: '4b2fd8b',
    data: '2026-12-29',
    resumo: 'C&M Gurupi: OS ou obra em cada atividade e correção na aprovação do campo',
    itens: [
      'No C&M Gurupi cada atividade tem uma OS ou uma obra, ao lançar, editar e aprovar',
      'Lista, anexos, exportação e relatórios consideram a obra de cada atividade',
      'Na aprovação do campo, "Corrigir" ajusta OS, obra e quantidade ou exclui itens e lança direto em Produção. O encarregado recebe o aviso no app e marca "Ciente"',
      'Editor de formulário: a página não volta mais para o início ao alterar um campo, e a etiqueta segue a "Coluna Real"',
    ],
  },
  {
    versao: 'cc9604e',
    data: '2026-12-29',
    resumo: 'Aprovação do campo: fotos dos rejeitados vão para o SharePoint',
    itens: [
      'Ao rejeitar, cada foto é copiada para Anexos Produção/<Contrato>/<Equipe>/<data>/Rejeitados e só então apagada do Supabase. O detalhe do registro continua mostrando as fotos',
      'Botão "Enviar fotos ao SharePoint" (Super Admin) no topo da tela: manda tudo o que está no bucket de fotos do campo. Turnos em andamento, fotos de obra e sobras vão para Anexos Produção/App de campo e continuam no Supabase',
      'O mesmo botão migra os anexos antigos (Storage do Supabase) para o SharePoint; os originais não são apagados',
      'Ao aprovar, a foto também sai do Supabase depois de copiada e conferida no SharePoint; o detalhe continua mostrando',
      '"Sair" agora encerra só o navegador atual, sem derrubar as sessões em outros aparelhos e sistemas',
      'Nos registros já rejeitados (ou se a cópia falhar), o botão "Mover fotos para o SharePoint" fica no bloco de fotos',
    ],
  },
  {
    versao: '8c4b89a',
    data: '2026-12-29',
    resumo: 'Aprovação do campo: quem enviou e excluir turno parado',
    itens: [
      'A aba "Em andamento" mostra a coluna "Enviado por"',
      'Turnos abertos há mais de 24 horas podem ser excluídos da lista. Não mexe no celular: se ele ainda tiver o turno e conectar, o turno volta a aparecer',
    ],
  },
  {
    versao: '635110a',
    data: '2026-12-29',
    resumo: 'Aprovação do campo: botão para copiar de novo as fotos que não chegaram ao SharePoint',
    itens: [
      'Produção → Aprovação do campo → Aprovados: quando alguma foto do registro não está nos anexos do lançamento, aparece "Copiar fotos de novo" no bloco de fotos. Não duplica as já copiadas',
      'Anexos: a mensagem "Não autorizado" passou a dizer em que etapa o login foi recusado (causa ainda em investigação)',
    ],
  },
  {
    versao: '4bcd745',
    data: '2026-12-28',
    resumo: 'Aprovação do campo: ordem dos horários',
    itens: [
      'No detalhe do registro, o horário de início aparece antes do horário fim',
    ],
  },
  {
    versao: '9f68720',
    data: '2026-12-28',
    resumo: 'Cadastro de equipes com um nome só',
    itens: [
      'As equipes passam a ter um único "Nome da Equipe", já com o encarregado, igual no lançamento e nos relatórios',
      'O campo "Sistema Produção" saiu do cadastro; o vínculo com o UAU continua em "Sistema UAU"',
    ],
  },
  {
    versao: 'b30ecc7',
    data: '2026-12-28',
    resumo: 'Aprovação do campo: botão Atualizar em andamento',
    itens: [
      'A aba "Em andamento" ganhou o botão Atualizar, que também reinicia a atualização automática quando pausada',
    ],
  },
  {
    versao: '0477cb0',
    data: '2026-12-27',
    resumo: 'Equipes ligadas ao UAU',
    itens: [
      'No cadastro de equipes, "Sistema UAU" passa a ser escolhido na lista de equipes do UAU (a mesma que o Frotas atualiza)',
      'O vínculo é pelo código da equipe no UAU; o nome acompanha se for alterado lá',
      'Corrigida a lista suspensa com pesquisa que ficava cortada na janela de edição',
    ],
  },
  {
    versao: 'c05c8ac',
    data: '2026-12-27',
    resumo: 'Aprovação do campo: limite na atualização automática',
    itens: [
      'A aba Em andamento atualiza sozinha por 10 minutos; depois, só recarregando a tela',
    ],
  },
  {
    versao: 'dfe7ba8',
    data: '2026-12-27',
    resumo: 'Aprovação do campo: fotos do turno em andamento',
    itens: [
      'As fotos abrem no visualizador, com navegação e download, como nos pendentes',
    ],
  },
  {
    versao: '475a259',
    data: '2026-12-27',
    resumo: 'Aprovação do campo: turnos em andamento',
    itens: [
      'Nova aba Em andamento mostra os turnos abertos no app de campo; somem ao finalizar ou descartar',
    ],
  },
  {
    versao: '301e393',
    data: '2026-12-27',
    resumo: 'Aprovação do campo: localização do turno',
    itens: [
      'Mostra onde o turno foi aberto e finalizado, com link para o mapa e a distância entre os pontos',
    ],
  },
  {
    versao: 'f576b86',
    data: '2026-12-26',
    resumo: 'Usuários: colaborador vinculado já no cadastro',
    itens: [
      'Novo Usuário tem o campo Colaborador vinculado, abaixo do e-mail',
    ],
  },
  {
    versao: '53fd590',
    data: '2026-12-26',
    resumo: 'Erros do Sistema: erros do app de campo na mesma tela',
    itens: [
      'A tela mostra de qual sistema veio o erro (Produção ou App de campo)',
    ],
  },
  {
    versao: 'e7cf821',
    data: '2026-12-26',
    resumo: 'Mensagens de erro claras e tela Erros do Sistema',
    itens: [
      'Erros do banco aparecem em português claro (ex.: "Já existe um usuário com esse nome")',
      'Configurações → Erros do Sistema: erros que os usuários receberam, com data, usuário e tela',
    ],
  },
  {
    versao: '854aba9',
    data: '2026-12-26',
    resumo: 'Usuários: cadastrar quem já tem login em outro sistema',
    itens: [
      'Novo Usuário com e-mail que já tem login (Frotas, RH) libera o acesso à Produção com a mesma senha',
      'Excluir é recusado quando o login também tem acesso ao Frotas além de consulta',
    ],
  },
  {
    versao: 'cd6fd52',
    data: '2026-12-26',
    resumo: 'Usuários: colaborador vinculado em todos os perfis',
    itens: [
      'O campo Colaborador vinculado aparece para qualquer perfil (antes só Encarregado) e não muda depois de salvo',
    ],
  },
  {
    versao: '7a55630',
    data: '2026-12-26',
    resumo: 'Colaborador desativado não faz mais login',
    itens: [
      'Ao desativar um colaborador, o usuário vinculado a ele é desativado e não entra mais',
      'A reativação do usuário é manual e só é aceita com o colaborador ativo',
    ],
  },
  {
    versao: 'e21097f',
    data: '2026-12-26',
    resumo: 'Usuários: perfil de Encarregado não muda mais',
    itens: [
      'Usuário salvo como Encarregado não pode mudar de perfil',
      'A equipe deixou de ser gravada no usuário: vale a do cadastro do colaborador (o app de campo precisa da versão nova)',
    ],
  },
  {
    versao: 'e0852d8',
    data: '2026-12-26',
    resumo: 'Usuários: salvar corrigido e equipe vinda do cadastro do encarregado',
    itens: [
      'Salvar Perfil voltou a funcionar (dava erro "infinite recursion")',
      'Usuário Encarregado: basta vincular o colaborador; a equipe vem do cadastro dele',
    ],
  },
  {
    versao: '5f43523',
    data: '2026-12-26',
    resumo: 'Login com celular',
    itens: [
      'A tela de login aceita e-mail ou celular, com a mesma senha (o celular precisa estar salvo no usuário)',
      'Recuperar a senha por WhatsApp agora pede o número do celular',
      'Cada celular só pode estar em um usuário',
    ],
  },
  {
    versao: 'a35d627',
    data: '2026-12-26',
    resumo: 'Usuários: criação corrigida e máscara no celular',
    itens: [
      'Criar usuário voltou a funcionar (dava erro "gen_salt does not exist")',
      'Campo Celular (WhatsApp) com máscara 00 0 0000-0000',
    ],
  },
  {
    versao: '51e9b41',
    data: '2026-12-26',
    resumo: 'Login: primeiro acesso e recuperação de senha por e-mail ou WhatsApp',
    itens: [
      'Na tela de login, "Primeiro acesso ou esqueci a senha" envia um código por e-mail ou WhatsApp para criar uma nova senha',
      'Configurações → Usuários: campo Celular (WhatsApp) e senha opcional ao criar o usuário',
      'Depois de salvo, o encarregado vinculado ao usuário não pode mais ser alterado',
    ],
  },
  {
    versao: 'e42cd22',
    data: '2026-12-26',
    resumo: 'Anexos: miniatura que não carregava',
    itens: [
      'Em Editar/Visualizar, quando a miniatura de uma foto falha ao carregar, o sistema tenta de novo (até 3 vezes)',
    ],
  },
  {
    versao: '67f2699',
    data: '2026-12-26',
    resumo: 'Novo relatório: Colaboradores por Mês',
    itens: [
      'Relatórios → Colaboradores por Mês: equipe em que cada colaborador mais participou, com detalhe por dia e valor',
      'Filtro por período e contrato, e botão para baixar em HTML',
    ],
  },
  {
    versao: '8b392de',
    data: '2026-12-26',
    resumo: 'Aprovação do Campo: lançamento e item de aprovação agora ficam ligados',
    itens: [
      'Excluir um lançamento que veio do campo devolve o item para "Pendentes", com aviso',
      'O lançamento mostra o selo "App de campo": quem enviou, quem aprovou e link para o item',
    ],
  },
  {
    versao: '8a8076d',
    data: '2026-12-25',
    resumo: 'Colaboradores: admissão e desligamento passam a ser feitos só pelo RH',
    itens: [
      'Configurações → Colaboradores: saíram os botões "+ Novo" e "Excluir"; novos colaboradores são cadastrados no RH',
      'Matrícula, Nome, Cargo e Ativo ficam só para leitura; na produção dá para alterar apenas a Equipe',
    ],
  },
  {
    versao: 'a78d2ac',
    data: '2026-12-25',
    resumo: 'Celular: Observação não fica mais escondida atrás do teclado',
    itens: [
      'Novo e Editar Lançamento: ao tocar em um campo de texto, como Observação, a tela rola para o campo aparecer acima do teclado',
    ],
  },
  {
    versao: 'c282508',
    data: '2026-12-25',
    resumo: 'Banco de dados mudou para o servidor da empresa',
    itens: [
      'O sistema passa a usar o mesmo banco do Frotas e do RH, no servidor da empresa. Lançamentos, cadastros, usuários e anexos foram levados junto',
      'Cadastro de colaboradores agora é único (o mesmo do RH); matrículas antigas de quem foi readmitido ficam inativas, com o número da matrícula no nome',
      'Só entra quem tem usuário ativo no sistema. As senhas continuam as mesmas',
      'O app de Campo e o Jurídico ainda usam o banco antigo: registros de campo ficam sem chegar para aprovação até a migração deles',
    ],
  },
  {
    versao: '7695717',
    data: '2026-11-22',
    resumo: 'Menu de botão direito (filtro rápido e ordenação) nos cadastros e nas demais tabelas de dados',
    itens: [
      'Mesmo menu de Registros de Produção e Anexos: botão direito no título da coluna abre filtro rápido + ordenação (Crescente, Decrescente ou Manter a ordem atual); botão direito na célula oferece "Filtrar pelo valor". Clicar no título não ordena mais',
      'Aplicado em todos os cadastros de Configurações (Colaboradores, Obras, Equipes, Contratos, Atividades, Usuários etc.), Preço Fixo por Vigência, Contratos Preço UPE, Disponibilidade Equipe, Feriados, Metas, Reajuste de Preço Fixo, Últimos Logins e na fila de Aprovação Campo',
      'Colunas calculadas dos cadastros (sem campo no banco) não têm o menu; em listas (Contrato, Equipe etc.) a ordenação é pelo código, não pelo nome',
      'Ficaram de fora relatórios com totais/PDF e as prévias de exportação/importação',
      'Código: hook src/hooks/useMenuColunas.jsx e src/utils/filtroColunas.js (usar em toda tabela de dados nova)',
    ],
  },
  {
    versao: 'b14a5a0',
    data: '2026-11-22',
    resumo: 'Filtro rápido e ordenação com o botão direito nas telas Registros de Produção e Anexos',
    itens: [
      'Botão direito no título de uma coluna abre "Filtro rápido para [coluna]": campo de filtro (texto, número, data ou lista, conforme a coluna), "Classificar os dados em ordem" (Crescente, Decrescente ou Manter a ordem atual, já marcado) e Ok/Cancelar. A coluna mostra ▲/▼ quando ordenada e ● quando filtrada. O filtro entra no painel FILTROS',
      'Botão direito numa célula oferece "Filtrar [coluna]: [valor]" (e remover o filtro). Em Anexos também tem "Abrir arquivo" e "Abrir registro"',
      'Em Registros de Produção, Valor Total não tem o menu (calculado em outra tabela) e Criado por só filtra. Contrato, Tipo Equipe, Equipe e Encarregado ordenam pelo código, não pelo nome',
      'Lançamento (Editar/Visualizar): removidos os botões { } de metadados brutos das seções Identificação e Atividades Executadas',
      'Código: componentes compartilhados src/components/FiltroRapidoColuna.jsx e MenuCelula.jsx',
    ],
  },
  {
    versao: 'e29e8b6',
    data: '2026-11-22',
    resumo: 'Aviso aos administradores quando o segredo do SharePoint estiver perto de vencer',
    itens: [
      'O segredo do app Azure "Sistema Produção Anexos" (login do sistema no SharePoint) vence em 20/11/2028. A partir de 30 dias antes, os perfis Super Admin e Admin veem um aviso no topo do Dashboard; depois de vencido, o aviso fica vermelho',
      'Se o segredo já tiver vencido, enviar ou carregar anexos mostra "O segredo do SharePoint expirou: avise o administrador para renová-lo" em vez de erro genérico',
      'Ao renovar: criar novo segredo no Entra, atualizar MS_CLIENT_SECRET na Vercel (com redeploy) e trocar a data em src/components/AvisoSegredoSharePoint.jsx',
    ],
  },
  {
    versao: 'dd5e32c',
    data: '2026-11-21',
    resumo: 'Aprovação Campo: as fotos do app de campo passam a ir para o SharePoint ao aprovar',
    itens: [
      'Ao clicar em "Aprovar e lançar em Produção", depois de criar o lançamento o sistema copia cada foto do app de campo (bucket campo-fotos do Supabase) para o SharePoint, na pasta Anexos Produção/<Contrato>/<Equipe>/<data>/, e liga ao lançamento em f_prod_arquivos. Elas aparecem em Editar/Visualizar e na aba Anexos. O botão mostra o andamento ("Copiando fotos... 2 de 5")',
      'Se alguma foto falhar, a aprovação continua valendo e a mensagem final avisa quantas não foram copiadas; as originais seguem no app de campo (nada é apagado). Repetir a cópia não duplica (nome fixo por foto: campo_<id>.jpg)',
      'Antes desta versão a aprovação não levava as fotos para o lançamento. O único registro já aprovado (lançamento 23638, 1 foto) não foi copiado; se precisar, a foto pode ser anexada em Editar',
    ],
  },
  {
    versao: '9f26ec9',
    data: '2026-11-21',
    resumo: 'Anexos dos lançamentos no SharePoint, visualizador em tela cheia e nova aba Anexos',
    itens: [
      'Novo/Editar Lançamento: novo card "Anexos" para adicionar fotos, PDF e outros arquivos (até 10 por lançamento no Novo; sem limite de quantidade em Editar; até 50 MB cada). Em Editar também dá para remover anexos (apaga do SharePoint e do banco). No modo Visualizar só consulta',
      'Onde ficam: SharePoint da Rede Forte (site raiz, biblioteca Documentos), pasta "Anexos Produção/<Contrato>/<Equipe>/<data da produção>/". Fotos são reduzidas para JPEG (lado maior 1600 px) antes do envio; arquivos acima de ~4 MB vão em partes direto ao SharePoint. Executáveis e scripts (.exe, .bat, .js, .sh...) são recusados',
      'Visualizador em tela cheia: fotos e PDF abrem com setas (← →, deslizar no celular), Esc, botão Tela cheia e Baixar. Funciona no Novo Lançamento (prévia local), em Editar/Visualizar e na aba Anexos. Outros tipos (Excel, Word...) também abrem no visualizador, mas em vez da prévia mostram o botão Baixar. Corrigido: no modo Visualizar não dava para ampliar a imagem (o formulário bloqueava cliques)',
      'Nova aba "Anexos" no menu: busca por filtros no mesmo padrão de Registros de Produção (Data da Produção, Contrato, Equipe, Encarregado, Nr. Obra, ID do Lançamento, Nome do Arquivo, Tipo de Arquivo, Enviado em) com botão Buscar, miniaturas e link para o lançamento. A navegação por pastas (estilo Explorer) foi feita e retirada; está no commit d89d534',
      'Banco: os anexos usam a tabela f_prod_arquivos. A coluna url dela é gerada (url do Storage + fullpath), então anexo do SharePoint é marcado por fullpath = "sharepoint/<caminho>" e o link de leitura é gerado na hora pela API. Os 795 anexos antigos continuam no Storage do Supabase (decisão: não migrar)',
      'Código: api/anexos-upload.js (enviar/excluir) e api/anexos-fotos.js (links de leitura), pelo Microsoft Graph com app do Azure "Sistema Produção Anexos" (permissão Sites.Selected só neste site). Vercel: variáveis MS_TENANT_ID, MS_CLIENT_ID e MS_CLIENT_SECRET (o segredo do Azure expira: renovar e atualizar na Vercel). Opcionais: MS_SITE_HOST, MS_SITE_PATH e MS_PASTA_RAIZ',
    ],
  },
  {
    versao: '81d4574',
    data: '2026-11-12',
    resumo: 'Disponibilidade: bloqueio de 2 lançamentos no mesmo dia para a mesma equipe',
    itens: [
      'Novo/Editar Lançamento: se a equipe já tem atividade de Disponibilidade (ex.: Recolha, Mato Grosso) na data, o sistema avisa e não salva. Antes o 2º lançamento era aceito, mas valia R$ 0',
      'Bloqueio só na tela (nada no banco): não vale para importação/API; nesses casos o 2º lançamento do dia continua valendo R$ 0. Para desfazer, apagar src/utils/disponibilidade.js e os blocos "BLOQUEIO DISPONIBILIDADE DIA ÚNICO" em NovoRegistro.jsx e EditarRegistro.jsx',
    ],
  },
  {
    versao: 'bdbe5f5',
    data: '2026-11-11',
    resumo: 'Celular, Disponibilidade no lançamento, UPE nas Atividades e aviso de reajuste',
    itens: [
      'Celular: Configurações → Usuários mostra a lista e o detalhe em telas separadas; Últimos Logins cabe na tela; Novo/Editar Lançamento ganhou barra de abas com ícone (Identificação, Atividades, Colaboradores), botão "Continuar" liberado só com os obrigatórios preenchidos, campos da atividade em duas colunas alinhadas e rodapé Cancelar/Salvar fixo',
      'Lançamento de Disponibilidade: ao escolher a atividade Disponibilidade, o formulário mostra o valor mensal, os dias de disponibilidade e o valor do dia da equipe no mês; a quantidade fica travada em 1 (o dia é a data da produção)',
      'A tela Produção → Disponibilidade (calendário) foi retirada por enquanto: o botão saiu da lista de Registros e o endereço direto volta para a lista. O lançamento é feito pelo formulário normal',
      'Configurações → Atividades: nova coluna "UPE da atividade" na lista (atividades de valor fixo mostram "-"; o preço delas fica na aba Preço Fixo)',
      'Banco: policies RLS de f_prod_registro, f_prod_atividades, f_prod_colaboradores e d_contratos passaram a avaliar fn_prod_eh_encarregado() e auth.uid() uma vez por consulta; corrige o statement timeout (HTTP 500) na contagem total do Dashboard. Tipo de equipe Recolha com grupo_atividades = 8 para exibir a atividade Disponibilidade',
    ],
  },
  {
    versao: '0d59fd1',
    data: '2026-11-09',
    resumo: 'Relatório Colaboradores por Equipe: corrigido o erro de statement timeout',
    itens: [
      'Em Relatórios → Exportação → Colaboradores por Equipe, a consulta passou a usar a função fn_prod_colaboradores_equipe, que checa o acesso uma vez só em vez de linha a linha; o erro "canceling statement due to statement timeout" (ex.: Faixa Goiás 2025 no ano todo) deixa de ocorrer',
    ],
  },
  {
    versao: 'c56db6b',
    data: '2026-11-06',
    resumo: 'Relatório Faixa Tocantins: coluna SERVICO mostra a descrição real',
    itens: [
      'Em Relatórios → Exportação → Faixa Tocantins, a coluna SERVICO não troca mais a descrição por nomes fixos (Trecho Livre, Árvore Isolada, Limpeza de Faixa, Reabertura de Faixa); agora mostra a descrição real da atividade, na prévia e no XLSX',
    ],
  },
  {
    versao: '51c9a88',
    data: '2026-11-05',
    resumo: 'Aprovação da produção lançada pelo app de campo',
    itens: [
      'Nova tela Aprovação Campo no menu (Super Admin, Admin e User Local): lista os registros de produção enviados pelo app de campo para aprovar. O menu mostra a quantidade de pendentes; o User Local só enxerga os contratos dele',
      'Novo perfil Encarregado: usa apenas o aplicativo de campo e não entra no sistema web (aparece o aviso "Este usuário acessa apenas pelo aplicativo de campo")',
      'Em Configurações → Gerenciar Usuários, o perfil Encarregado ganhou os campos Encarregado vinculado e Equipe vinculada, para o app já abrir os registros com equipe, contrato e encarregado preenchidos',
    ],
  },
  {
    versao: '53de7db',
    data: '2026-11-04',
    resumo: 'Dashboard: o aviso de cache mostra o dia e a hora',
    itens: [
      'Em Relatórios → Dashboard, o texto "Cache de ..." mostrava só a hora em que os dados foram salvos; agora mostra também a data (dd/mm/aaaa hh:mm)',
    ],
  },
  {
    versao: '777c565',
    data: '2026-10-24',
    resumo: 'Planejamento: bandeiras de parada com o tempo parado nos trajetos dos veículos',
    itens: [
      'No trajeto do dia de um veículo (popup → Ver trajeto) as paradas aparecem como bandeiras numeradas por ordem de horário, como no Frotas. Clicar mostra quanto tempo ficou parado, o horário de início e fim e as coordenadas (link para o Google Maps); paradas muito próximas (200 m ou coladas na tela) viram uma bandeira escura "×N" com o total parado e a lista. Parada que terminou há menos de 10 min aparece como "até agora"',
      'A barra do trajeto passou a mostrar também o total parado no dia',
      'Regra de contagem igual à do Frotas: o banco (frota_trajeto) decide a parada pelo raio de 20 m, velocidade até 10 km/h, deriva de GPS e lacunas de 10 min; por cima, a API reconstrói paradas a partir dos pontos (raio 150 m, até 2 h entre pontos, mínimo 2 min) e funde paradas vizinhas (150 m, 2 h, sem movimento acima de 10 km/h nem afastamento de 200 m). Conferido com o código do Frotas em 3 veículos x 7 dias: resultados idênticos',
    ],
  },
  {
    versao: 'b58cea5',
    data: '2026-10-24',
    resumo: 'Planejamento: o mapa lembra se os veículos estavam ligados ou desligados',
    itens: [
      'A escolha de ligar/desligar a camada de veículos (ícone 🚚 no mapa) é guardada por usuário e vale para as abas RMB, RIP e MEC: ao entrar de novo o mapa abre como foi deixado. Desligar numa aba já desliga nas outras. Aberto desligado, o mapa nem consulta o Frotas',
      'A preferência fica no navegador (localStorage): em outro computador ou navegador a camada começa ligada',
    ],
  },
  {
    versao: 'b1719a2',
    data: '2026-10-24',
    resumo: 'Planejamento: botão dos veículos virou só um ícone, abaixo do botão de camadas',
    itens: [
      'Nos mapas RMB, RIP e MEC o indicador de veículos passou para o canto superior direito, logo abaixo do botão de camadas, e mostra só o ícone 🚚 (verde = ligado, cinza = desligado, vermelho = erro). Um clique liga/desliga; a quantidade, a hora da atualização e a mensagem de erro aparecem ao passar o mouse',
    ],
  },
  {
    versao: '4959861',
    data: '2026-10-24',
    resumo: 'Planejamento: clicar no indicador de veículos liga/desliga a camada',
    itens: [
      'Nos mapas RMB, RIP e MEC, clicar no indicador "🚚 N veículos" (canto superior esquerdo) desliga os veículos do mapa; desligado, ele fica apagado ("Veículos desligados") e um novo clique religa e enquadra os veículos. Continua sincronizado com o botão "🚚 Veículos" do menu de camadas',
    ],
  },
  {
    versao: 'c58d477',
    data: '2026-10-24',
    resumo: 'Planejamento: veículos no mapa sem a placa embaixo do ícone',
    itens: [
      'Na camada "Veículos" dos mapas RMB, RIP e MEC o ícone aparece sozinho, sem o rótulo da placa embaixo; a placa continua no popup ao clicar no veículo',
    ],
  },
  {
    versao: 'cbb01d6',
    data: '2026-10-24',
    resumo: 'Planejamento: indicador fixo dos veículos no mapa, com enquadramento e mensagem de erro',
    itens: [
      'Os mapas RMB, RIP e MEC ganharam um indicador no canto superior esquerdo ("🚚 3 veículos · hora"): clicar nele enquadra o mapa nos veículos rastreados, sem precisar procurá-los entre os pontos de serviço',
      'Quando algo falha (sem login, sessão expirada, integração com o Frotas fora do ar) o indicador fica vermelho e mostra o motivo, em vez de só um aviso de 3 segundos',
      'Para desenvolvimento: o npm run dev passa a servir a função api/frota-veiculos.js (vite.config.js), então a camada de veículos funciona também em localhost',
    ],
  },
  {
    versao: 'a7ba821',
    data: '2026-10-24',
    resumo: 'Planejamento: o mapa mostra só os veículos da regional Goiás',
    itens: [
      'A camada "Veículos" dos mapas RMB, RIP e MEC passou a listar apenas os rastreadores da regional Goiás do Frotas (hoje 3 veículos). O filtro é feito na função api/frota-veiculos.js, então veículos de outras regionais nem chegam ao navegador; o trajeto de um veículo de outra regional é recusado',
      'Para incluir outras regionais (ex.: Goianésia, id 6), definir FROTA_REGIONAIS=1,6 nas variáveis da Vercel e publicar de novo',
    ],
  },
  {
    versao: 'ca59208',
    data: '2026-10-24',
    resumo: 'Planejamento: veículos rastreados (Frotas) no mapa, com posição ao vivo e trajeto do dia',
    itens: [
      'Os mapas RMB, RIP e MEC ganharam a camada "🚚 Veículos" (menu de camadas, canto superior direito, ligada por padrão): mostra a última posição de cada veículo rastreado do sistema Frotas, com a placa e a cor da situação (verde em movimento, amarelo parado, cinza sem sinal há mais de 30 min). A posição atualiza sozinha a cada 30 segundos',
      'Clicar no veículo abre situação, velocidade, último sinal, modelo, motorista, equipe e operação. Escolhendo um dia e clicando em "Ver trajeto", o mapa desenha o percurso do dia, com início, último ponto e as paradas (com o tempo parado); o botão "Limpar" remove o trajeto',
      'Os dados vêm do Supabase do Frotas (outro banco). O navegador não fala direto com ele: a função api/frota-veiculos.js confere o login da Produção (usuário ativo) e consulta o Frotas com um usuário dedicado, somente leitura (mapa-planejamento@dbmachado.com, papel MOTORISTA, sem acesso a colaboradores/RH). IMEI e telefone dos rastreadores não são enviados à tela',
      'Vercel: variáveis FROTA_SUPABASE_URL, FROTA_SUPABASE_ANON_KEY, FROTA_USER_EMAIL e FROTA_USER_PASSWORD. Código da camada em public/frota-veiculos.js, compartilhado pelos três mapas',
    ],
  },
  {
    versao: 'eb7dff9',
    data: '2026-10-21',
    resumo: 'Pagamento por disponibilidade: cadastro mensal por equipe e calendário de dias trabalhados',
    itens: [
      'Configurações → Atividades ganhou a aba "Disponibilidade": por equipe e mês, o Super Admin cadastra os dias de disponibilidade e o valor mensal (ex.: Recolha Poda e Faixa MT, R$ 75.000,00). A tabela mostra valor do dia, dias lançados e faturamento de cada mês, com aviso de mês sem cadastro e de dias a mais que o previsto',
      'Nova tela Produção → Disponibilidade (botão na lista de Registros): o operador escolhe a equipe e o mês, marca os dias trabalhados no calendário e salva. Cada dia vira um registro normal com a atividade de disponibilidade; desmarcar apaga o dia. Dia futuro não pode ser marcado',
      'Valor do dia = valor mensal ÷ dias de disponibilidade, calculado no banco com os centavos distribuídos: o mês completo fecha exatamente no valor mensal e dias faltantes descontam só o próprio dia. Editar o cadastro do mês recalcula os dias já lançados',
      'Mais dias que o previsto: o sistema avisa mas permite. Mês sem cadastro: permite marcar, o valor fica R$ 0,00 até o cadastro existir',
      'Atividades: novo campo "Pago por disponibilidade" marca a atividade que usa esse cálculo (atividade 4842 Disponibilidade, contrato Poda e Faixa MT)',
      'Banco: tabela d_equipes_disponibilidade, view view_prod_disponibilidade_mes, funções fn_prod_*disponibilidade* e triggers trg_prod_disp_*. Script aplicado: supabase/disponibilidade_equipe_21_10_2026.sql',
    ],
  },
  {
    versao: '9ee98bf',
    data: '2026-10-16',
    resumo: 'Usuários: botão Ativar/Desativar e bloqueio de login para usuário inativo',
    itens: [
      'Configurações → Usuários ganhou o botão "Desativar Usuário" / "Ativar Usuário" (pede confirmação ao desativar); a lista mostra a etiqueta "Inativo" e esmaece a linha. O botão fica bloqueado no próprio usuário logado',
      'Usa a função definir_status_usuario do banco, que marca d_auth_user.ativo e também bane a conta no Supabase Auth, bloqueando o login até por chamada direta à API',
      'Tela de Login: conta bloqueada mostra "Usuário desativado. Procure o administrador do sistema." em vez de "E-mail ou senha incorretos"',
      'Quem já estava logado e tem ativo = false é desconectado ao carregar o perfil',
      'Usuários que já estavam marcados como inativos sem bloqueio no Auth passam a ser barrados pelo app via ativo = false; para banir também no Auth, usar Ativar e depois Desativar neles em Configurações → Usuários',
    ],
  },
  {
    versao: '18e027b',
    data: '2026-10-16',
    resumo: 'Permissões: Super Admin passa a ser decidido só pelo perfil, não pela coluna is_super_admin',
    itens: [
      'Corrige o erro de política de segurança em nível de linha ao cadastrar subestação: parte dos Super Admins tinha a coluna is_super_admin nula e era bloqueada',
      'Policies e funções do banco passaram a reconhecer Super Admin só pelo perfil (d_auth_roles.name); a coluna is_super_admin é ignorada em todo o banco',
      'Vale para as tabelas de cadastro e configuração (subestações, campos, preço fixo) e para os módulos de obra e judicial: o acesso de Super Admin passa a seguir o perfil',
      'Scripts aplicados: supabase/remover_is_super_admin_producao_16_10_2026.sql e supabase/remover_is_super_admin_campo_judicial_16_10_2026.sql',
    ],
  },
  {
    versao: '9201c1e',
    data: '2026-10-02',
    resumo: 'Atividades: opção "Todas" fixa no Grupo Equipe e correção do erro ao salvar sem grupo',
    itens: [
      'Campo "Grupo Equipe (opcional)" ganhou a opção "Todas", fixa na primeira linha da lista mesmo ao rolar ou pesquisar',
      '"Todas" grava 0, valor que Novo Registro e Editar Registro já tratam como "aparece para todos os tipos de equipe"; o item "Desativada" (id 0) saiu da lista para não duplicar',
      'Corrige erro 400 ao salvar atividade com o grupo vazio (a coluna tipo_equipe_id não aceita vazio); atividade nova já começa com "Todas"',
      'Importação XLSX: tipo_equipe_id em branco passa a gravar 0 (Todas) em vez de falhar',
    ],
  },
  {
    versao: '2827a11',
    data: '2026-10-02',
    resumo: 'Dashboard: Análise Mensal com cabeçalho dos meses fixo e tela cheia sem rolar a página',
    itens: [
      'Na aba Análise Mensal, a linha dos meses fica fixa no topo e a barra de rolagem horizontal fica sempre visível: a tabela tem a altura da tela e rola por dentro',
      'Em tela cheia, a página ocupa exatamente a tela: cabeçalho, filtros e abas ficam fixos e só o conteúdo da aba rola (na Análise Mensal, só a tabela)',
    ],
  },
  {
    versao: 'd972b29',
    data: '2026-10-02',
    resumo: 'Novo relatório "Colaboradores por Equipe" na Exportação de Dados',
    itens: [
      'Relatórios → Exportação ganhou o card "Colaboradores por Equipe": colunas Data, Equipe, Matrícula, Nome e Valor Produção, 1 linha por colaborador por dia por equipe',
      'Valor Produção vem do valor_por_colaborador da view_prod_relatorio_colaborador (via fn_prod_relatorio_colaboradores): só atividades com bonificação, dividido pelos colaboradores do registro; soma quando há mais de um registro no dia/equipe',
      'Filtros de período e contrato, mais filtros dinâmicos iguais ao Relatório Geral (Equipe, Matrícula, Nome, Valor Produção), aplicados sem recarregar',
      'Exportação em XLSX com a data em formato de data e o valor como número',
    ],
  },
  {
    versao: 'd665d6c',
    data: '2026-09-29',
    resumo: 'Corrige R$ 1,00 indevido nas justificativas e remove o trigger de UPE',
    itens: [
      'Justificativas apareciam com R$ 1,00 no Dashboard e nos registros: o UPE delas estava NULL no cadastro e a fórmula de valor_total trata UPE NULL como 1',
      'As 32 atividades de justificativa passaram a ter UPE = 0 em d_atividades, e nenhum lançamento de justificativa ficou com valor diferente de 0',
      'Removido o trigger trigger_atualizar_upe de f_prod_atividades: Novo Registro e Editar Registro já gravam upe e preco_upe calculados (preço fixo por vigência, justificativa 0, tipo UPE pelo cadastro)',
      'Após a correção, clicar em Atualizar no Dashboard para renovar o cache',
    ],
  },
  {
    versao: '71a6cc6',
    data: '2026-09-29',
    resumo: 'UPE exibido com até 6 casas decimais nos registros de produção',
    itens: [
      'Novo Registro e Editar Registro passam a mostrar o UPE com até 6 casas (mínimo de 2), em vez de 4, refletindo o valor real gravado em f_prod_atividades.upe',
    ],
  },
  {
    versao: '82a1e33',
    data: '2026-09-29',
    resumo: 'Preço fixo por atividade aceita até 6 casas decimais',
    itens: [
      'Tela Configurações → Atividades → Preço Fixa deixa de arredondar o valor em 2 casas: grava e exibe até 6 casas (mínimo de 2 na exibição)',
      'Coluna valor de d_atividades_preco_fixo alargada de numeric(12,2) para numeric(12,6), igual à coluna upe de f_prod_atividades',
    ],
  },
  {
    versao: 'dashboard-v9',
    data: '2026-09-16',
    resumo: 'Corrige valores e cache do Dashboard de Produção',
    itens: [
      'Valores monetários do Dashboard agora usam o valor_producao oficial retornado pelo banco, corrigindo diferenças causadas pelo recálculo de UPE × preço × quantidade',
      'A auditoria por mês e equipe confirmou todos os 11.311 itens de atividade de 2026 e corrigiu uma diferença total de R$ 118,69',
      'O cache não expira mais automaticamente depois de 3 horas: permanece salvo por ano até o usuário clicar em Atualizar',
      'Cache migrado para IndexedDB e atualizado para a versão v9: o volume anual ocupa cerca de 9 MB e excedia o limite do localStorage, fazendo os dados serem baixados novamente a cada abertura',
    ],
  },
  {
    versao: '939043e',
    data: '2026-09-16',
    resumo: 'Corrige Dashboard sem dados (Painel Principal / Análise Mensal)',
    itens: [
      'A view materializada por trás da função fn_prod_dados_anuais parou de ser atualizada em 18/06/2026 — as abas Painel Principal e Análise Mensal do Dashboard vinham mostrando zero produção pra qualquer período, não só setembro',
      'Fonte de dados trocada pra fn_prod_relatorio_equipes (mesma função em tempo real já usada na aba Produção Detalhada)',
      'Cache do navegador (sessionStorage) invalidado pra quem já tinha o resultado vazio salvo como se fosse válido',
    ],
  },
  {
    versao: '24d0c57',
    data: '2026-09-12',
    resumo: 'Libera campo UPE da atividade, só pra Tipo = UPE',
    itens: [
      'd_atividades.upe estava marcado como somente leitura, o que o excluía do formulário e do que era salvo — não dava pra cadastrar esse valor pra nenhuma atividade, nem as do Tipo UPE, que dependem dele pra calcular o valor do lançamento',
      'Campo "UPE da atividade" agora aparece no formulário só quando Tipo = UPE, e é obrigatório nesse caso',
      'Tooltip de ajuda dos campos passa a respeitar quebras de linha no texto',
    ],
  },
  {
    versao: '10599aa',
    data: '2026-09-12',
    resumo: 'Corrige erro de permissão em Bonificações',
    itens: [
      'Bonificações consultava a view_prod_relatorio_colaborador diretamente, cujo acesso foi revogado numa migração de segurança anterior — passou a dar "permission denied for view" pra qualquer usuário',
      'Agora usa a função fn_prod_relatorio_colaboradores (mesma RPC segura que o Painel de Equipes já usa)',
    ],
  },
  {
    versao: 'b69d715',
    data: '2026-09-12',
    resumo: 'Ícone de ajuda no Painel de Equipes',
    itens: [
      'Explica como PARADO e PARALISADA são calculados, as faixas de cor por % da meta, o período padrão e os ícones de cada card',
    ],
  },
  {
    versao: '03a3b56',
    data: '2026-09-12',
    resumo: 'Grupo Equipe vira select e Contrato obrigatório condicional em Atividades',
    itens: [
      'Campo "Grupo Equipe (opcional)" deixa de ser número livre e passa a ser select pesquisável com as opções de d_tipo_equipe',
      'Contrato passa a ser obrigatório ao cadastrar/editar atividade, exceto quando Tipo = Justificativa',
      'Importação por XLSX aplica a mesma regra: bloqueia o import inteiro e lista as linhas sem contrato quando tipo_preco é upe ou fixo',
    ],
  },
  {
    versao: '985beff',
    data: '2026-09-12',
    resumo: 'Mantém contrato selecionado ao ir de Preço Fixo pra Reajuste',
    itens: [
      'Botão "Reajuste de Preço Fixo" leva o contrato selecionado via query string, que a tela de Reajuste já lê na inicialização',
      'Ícone de ajuda ao lado do título de Reajuste de Preço Fixo, abrindo modal com a explicação — substitui o card de aviso fixo abaixo do título',
    ],
  },
  {
    versao: 'a7edff8',
    data: '2026-09-12',
    resumo: 'Resumo em PDF/imagem no lançamento e correção da impressão',
    itens: [
      'Ações "Resumo (PDF)" e "Resumo (imagem)" em cada lançamento de produção, substituindo a antiga ação "Imprimir"',
      'A impressão (window.print) tinha um bug de paginação: containers flex não quebram entre páginas, jogando todo o conteúdo pra folha 2',
      'Mantido fix de @media print (display:block nesses containers) pra impressão manual via Ctrl+P',
    ],
  },
  {
    versao: '15c80b7',
    data: '2026-09-12',
    resumo: 'Restaura Painel de Equipes e enriquece Produção Detalhada no Dashboard',
    itens: [
      'Nova tela /relatorios/painel: status de cada equipe (parada, paralisada, % da meta) no período, com colaboradores e justificativas/observações',
      'Aba "Produção Detalhada" do Dashboard: agrupamento por contrato, dias trabalhados, encarregado, meta e % de atingimento por equipe, colaboradores expansíveis',
    ],
  },
  {
    versao: 'd5906d1',
    data: '2026-09-04',
    resumo: 'Tabela renomeada: d_atividades_preco_fixa → d_atividades_preco_fixo',
    itens: [
      'Renomeação aplicada direto no banco (com correção da função do trigger que resolve o preço vigente no lançamento)',
      'Sem impacto visível pra quem usa o sistema — só organização interna do banco',
    ],
  },
  {
    versao: '60c57f3',
    data: '2026-09-04',
    resumo: 'Trava no banco contra cadastro errado de Tipo e LM/LV em Atividades',
    itens: [
      'd_atividades.tipo_preco só aceita upe, fixo ou justificativa; tipo_lm_lv só aceita LM ou LV',
      'Protege principalmente a importação por XLSX, que aceitava qualquer texto nessas colunas — agora um erro de digitação é barrado na hora em vez de entrar errado silenciosamente',
    ],
  },
  {
    versao: 'f561f46',
    data: '2026-09-04',
    resumo: 'Correção crítica: lançamento de produção estava salvando sem atividade',
    itens: [
      'Um trigger do banco (atualizar_is_justificativa) ainda dependia da coluna d_atividades.referencia_codigo, removida anteriormente — isso bloqueava toda inserção de atividade em Novo Registro/Editar Registro, silenciosamente',
      'Corrigido o trigger direto no banco (sql_corrigir_trigger_is_justificativa.sql) pra usar tipo_preco no lugar',
      'Novo Registro e Editar Registro agora verificam erro ao salvar as atividades do registro — se algo falhar, mostra aviso em vez de salvar o registro incompleto sem avisar',
    ],
  },
  {
    versao: '5d16489',
    data: '2026-09-04',
    resumo: 'Coluna tipo_upe_fixa renomeada para tipo_preco',
    itens: [
      'Nome mais claro pro que a coluna representa hoje (3 valores: upe, fixo, justificativa — não só upe/fixa como antes)',
      'Requer rodar sql_renomear_tipo_upe_fixa.sql no Supabase',
    ],
  },
  {
    versao: '25f2cc1',
    data: '2026-09-04',
    resumo: 'Telas dedicadas de Preço Fixo/UPE, abas de navegação e renomeação de colunas em Atividades',
    itens: [
      'Preço Fixo e Preço UPE viraram telas dedicadas (agrupadas por atividade/contrato, preço vigente em destaque, agendados e histórico recolhível), no lugar da tabela genérica de antes',
      'Abas de navegação (Cadastro / Preço Fixo / Preço UPE) compartilhadas entre as telas de Atividades — removidas dos cards separados em Configurações',
      'Novo Registro/Editar Registro passam a resolver o preço Fixo pela vigência cadastrada (igual já fazia com UPE), em vez de sempre usar o valor estático da atividade',
      'Migrado o conceito de "atividade de justificativa" (antes na coluna removida referencia_codigo) para tipo_preco = \'justificativa\'; código da atividade "Em Andamento" da Limpeza de Subestação virou jus.232',
      'Tabelas com ordenação por cabeçalho agora têm desempate estável (evita linha repetida/sumida ao paginar) e suporte a largura máxima de coluna',
      'Renomeadas as colunas de d_atividades: DESCRICAO_BASICA_SISTEMA → descricao, UPE → upe, ADICIONAL_30 → adicional_30, e os valores FIXA → fixo / UPE → upe',
      'Requer ter rodado sql_renomear_colunas_atividades.sql (e sql_migrar_justificativa_para_tipo_upe_fixa.sql) no Supabase',
    ],
  },
  {
    versao: '633c5c4',
    data: '2026-08-28',
    resumo: 'Limpeza de Subestação: Data Início da Visita digitada direto no lançamento',
    itens: [
      'Novo campo "Data Início da Visita" no lançamento de Limpeza de Subestação — dá pra digitar o início da visita direto no registro de conclusão, sem precisar criar um lançamento separado de "Em Andamento" só pra marcar quando começou',
      'Elimina a ambiguidade de casar visitas pelo número da OS: o relatório de exportação passa a usar essa data quando preenchida, mantendo o pareamento antigo (por subestação + "Em Andamento" mais recente) só pros lançamentos que já existem',
      'Requer rodar sql_campo_data_inicio_visita.sql no Supabase pra cadastrar o campo',
    ],
  },
  {
    versao: 'ad1c54d',
    data: '2026-08-28',
    resumo: 'Ordenação por clique no cabeçalho das listagens',
    itens: [
      'Clicar no título de qualquer coluna (Contrato, Vigência Início, etc.) ordena a lista por ela — clicar de novo inverte crescente/decrescente',
      'Vale pra todas as telas que usam listagem em tabela (Preço UPE, Preço Fixa, Atividades, etc.)',
    ],
  },
  {
    versao: 'bff33ad',
    data: '2026-08-28',
    resumo: 'Preço UPE por Contrato também simplificado: só Vigência Início',
    itens: [
      'Mesma lógica do Preço Fixa aplicada ao Preço UPE — sem precisar fechar vigência ao cadastrar um novo preço',
      'Diferente do Preço Fixa, essa resolução acontece no front-end (Novo Registro / Editar Registro), não em trigger do banco — não precisou de SQL manual desta vez',
      'Tela "Preço UPE por Contrato": campo Vigência Fim removido',
    ],
  },
  {
    versao: '7491ff6',
    data: '2026-08-28',
    resumo: 'Preço Fixa simplificado: só Vigência Início, sem Vigência Fim',
    itens: [
      'O preço vigente numa data é sempre o de maior Vigência Início que seja menor ou igual a ela — não precisa mais fechar o preço anterior ao cadastrar um novo',
      'Reajuste de Preço Fixa e Preço Fixa por Vigência: campo Vigência Fim removido da tela',
      'Requer rodar sql_preco_fixa_sem_vigencia_fim.sql no Supabase (atualiza o trigger que resolve o preço no lançamento)',
    ],
  },
  {
    versao: 'c66aeed',
    data: '2026-08-28',
    resumo: 'Reajuste de Preço Fixa por contrato',
    itens: [
      'Nova tela (Atividades → "Reajuste de Preço Fixa"): escolhe o contrato, lista as atividades tipo FIXA com o preço vigente, aplica um percentual geral (recalcula todas de uma vez, ainda editável linha a linha) ou digita o valor manualmente',
      'Ao salvar, encerra o preço atual e cria um novo a partir da data do reajuste — mantém o histórico completo em d_atividades_preco_fixa',
      'Página de Atualizações (esta aqui): histórico de versões publicadas, visível só para danilo@dbmachado.com',
    ],
  },
  {
    versao: '60f2a2b',
    data: '2026-08-28',
    resumo: 'Sincronização com o histórico principal (GitHub) e novo cadastro de Metas',
    itens: [
      'Metas: substitui upload/download de planilha Excel por cadastro direto de meta mensal por tipo de equipe e período',
      'Feriados: nova tela de cadastro de feriados nacionais, usados no cálculo da meta diária (desconta domingos e feriados, sábado conta meio dia)',
      'Limpeza de Subestação: novo módulo — cadastro de subestações, atividade "Em Andamento", preço FIXA por vigência, relatório de exportação próprio',
      'Editor de Formulário: campo Equipe virou configurável (dá pra remover por tipo de equipe) e parou de aparecer/obrigar indevidamente em contratos de presença',
      'Dashboard de Análise: navegação simplificada, um só botão "Voltar" no topo',
      'Planejamento: camada de rodovias e divisas estaduais sobreposta ao mapa de satélite; correções de zoom e camadas do CARTO',
      'Log de acesso migrado de d_login_log para d_pageview_log',
      'Colaboradores: novo filtro por contrato na listagem',
    ],
  },
]

function fmtData(d) {
  if (!d) return '—'
  const [a, m, dia] = d.split('-')
  return `${dia}/${m}/${a}`
}

export default function Atualizacoes() {
  const navegar = useNavigate()

  return (
    <div className="pagina">
      <div className="pagina-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button className="btn btn-secundario" onClick={() => navegar('/configuracoes')}
            style={{ padding: '6px 12px', fontSize: 13 }}>← Voltar</button>
          <h1 className="pagina-titulo" style={{ margin: 0 }}>Atualizações do Sistema</h1>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {VERSOES.map(v => (
          <div key={v.versao} className="card">
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
              <span style={{
                fontFamily: 'monospace', fontSize: 12, fontWeight: 700, color: '#1a56db',
                background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 6, padding: '2px 8px',
              }}>{v.versao}</span>
              <span style={{ fontSize: 12, color: '#9ca3af' }}>{fmtData(v.data)}</span>
            </div>
            <div style={{ fontSize: 14, fontWeight: 600, color: '#1e2a3b', marginBottom: 10 }}>{v.resumo}</div>
            <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 5 }}>
              {v.itens.map((item, i) => (
                <li key={i} style={{ fontSize: 13, color: '#374151', lineHeight: 1.5 }}>{item}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  )
}
