class DCLogic{constructor(p){this.props=p}setState(u){this.state={...this.state,...(typeof u==='function'?u(this.state):u)};dessiner()}}
const CUVEES = [
  { id: 'collection', nom: 'Collection', prix: 25000, format: '50 cl, en coffret', accroche: 'Agrumes et amertume affirmée', texte: 'Une cuvée aux notes d’agrumes, portée par une amertume affirmée qui lui confère caractère et longueur en bouche.', texte2: 'Une expression plus vive et structurée, destinée aux amateurs de profils aromatiques francs et élégants.', img: 'assets/img/liqueurs2/collection.webp', alt: 'Bouteille Axwevi Collection et son verre', cadre: '30% 100%', cadrePage: '30% 90%', cadreMini: '62% 60%' },
  { id: 'edition', nom: 'Edition', prix: 25000, format: '70 cl, en coffret', accroche: 'Caramel, rondeur et gourmandise', texte: 'Une cuvée aux notes délicates de caramel, offrant une texture ronde et généreuse en bouche.', texte2: 'Une expression chaleureuse et gourmande, pensée pour une dégustation tout en douceur.', img: 'assets/img/liqueurs2/edition.webp', alt: 'Bouteilles Axwevi Edition à la lueur des bougies', cadre: '31% 70%', cadrePage: '30% 62%', cadreMini: '40% 70%' },
  { id: 'miniature', nom: 'Miniature', prix: 4500, format: '90 ml', accroche: 'À découvrir, à offrir, à emporter', texte: 'Le format miniature pour découvrir ou offrir l’univers Axwévi.', texte2: 'Une invitation à l’expérience, dans un format élégant et pratique pour le voyage.', img: 'assets/img/liqueurs2/miniature.webp', alt: 'Bouteille Axwevi Miniature et son verre', cadre: '27% 100%', cadrePage: '30% 90%', cadreMini: '62% 90%' }
];
const fcfa = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, '\u00a0') + '\u00a0FCFA';
class Component extends DCLogic {
  constructor(props) {
    super(props);
    this.state = { ecran: null, ouvert: 'collection', id: 'collection', qte: 1, lot: 12, retrait: false, totalCommande: 0, panier: props.ecran === 'panier' ? { collection: 1, miniature: 6 } : {} };
  }
  aller(ecran, plus) { this.setState({ ecran, ...plus }); window.scrollTo(0, 0); }
  change(id, d) {
    this.setState((s) => {
      const panier = { ...s.panier, [id]: Math.max(0, (s.panier[id] || 0) + d) };
      return { panier };
    });
  }
  renderVals() {
    const s = this.state;
    const ecran = s.ecran ?? this.props.ecran ?? 'accueil';
    const tout = CUVEES.map((c) => ({
      ...c,
      prixTxt: fcfa(c.prix),
      ouvert: s.ouvert === c.id,
      largeur: s.ouvert === c.id ? '25%' : '0%',
      visible: s.ouvert === c.id ? 'visible' : 'hidden',
      ouvrir: () => this.setState({ ouvert: c.id }),
      voir: () => this.aller('produit', { id: c.id, qte: 1 }),
      ajouter: () => this.change(c.id, 1),
      n: s.panier[c.id] || 0,
      sousTotal: fcfa(c.prix * (s.panier[c.id] || 0)),
      moins: () => this.change(c.id, -1),
      plus: () => this.change(c.id, 1),
      moinsLabel: 'Une ' + c.nom + ' de moins',
      plusLabel: 'Une ' + c.nom + ' de plus'
    }));
    const lignes = tout.filter((c) => c.n > 0);
    const total = lignes.reduce((t, c) => t + c.n * c.prix, 0);
    return {
      estAccueil: ecran === 'accueil', estProduit: ecran === 'produit', estPanier: ecran === 'panier', estMerci: ecran === 'merci',
      allerAccueil: () => this.aller('accueil'),
      allerPanier: () => this.aller('panier'),
      nb: lignes.reduce((t, c) => t + c.n, 0),
      bouteilles: tout,
      produit: tout.find((c) => c.id === s.id),
      autres: tout.filter((c) => c.id !== s.id),
      voirCollection: tout[0].voir, voirEdition: tout[1].voir,
      lots: [6, 12, 24, 50].map((n) => ({ n, actif: s.lot === n, fond: s.lot === n ? '#E2A05A' : 'transparent', encre: s.lot === n ? '#3A0A08' : '#F7E2D0', choisir: () => this.setState({ lot: n }) })),
      lot: s.lot, lotTotal: fcfa(s.lot * 4500),
      ajouterLot: () => this.change('miniature', s.lot),
      qte: s.qte,
      moins: () => this.setState({ qte: Math.max(1, s.qte - 1) }),
      plus: () => this.setState({ qte: s.qte + 1 }),
      ajouterProduit: () => { this.change(s.id, s.qte); this.aller('panier'); },
      lignes, vide: lignes.length === 0, rempli: lignes.length > 0, total: fcfa(total),
      livraison: !s.retrait, retrait: s.retrait,
      choisirLivraison: () => this.setState({ retrait: false }),
      choisirRetrait: () => this.setState({ retrait: true }),
      totalCommande: fcfa(s.totalCommande),
      commander: (e) => { e.preventDefault(); this.aller('merci', { totalCommande: total, panier: {} }); }
    };
  }
}

const lire=(p,v)=>p==='true'?true:p==='false'?false:p.split('.').reduce((o,k)=>o==null?o:o[k],v);
const TROU=/\{\{\s*([\w.$]+)\s*\}\}/g;
const val=(s,v)=>{const m=s.match(/^\{\{\s*([\w.$]+)\s*\}\}$/);return m?lire(m[1],v):s.replace(TROU,(_,p)=>lire(p,v)??'')};
function rendre(n,v,out){
 for(const c of n.childNodes){
  if(c.nodeType===3){out.appendChild(document.createTextNode(String(val(c.data,v)??'')));continue}
  if(c.nodeType!==1)continue;
  const tag=c.localName;
  if(tag==='sc-if'){if(val(c.getAttribute('value'),v))rendre(c,v,out);continue}
  if(tag==='sc-for'){(val(c.getAttribute('list'),v)||[]).forEach((x,i)=>rendre(c,{...v,[c.getAttribute('as')]:x,$index:i},out));continue}
  const e=document.createElement(tag);e._ev={};
  for(const a of c.attributes){const x=val(a.value,v);
   if(a.name.startsWith('on')){e._ev[a.name.slice(2)]=x;continue}
   if(a.name==='checked'){e._coche=!!x;continue}
   if(a.name==='defaultchecked'){if(x)e.setAttribute('checked','');continue}
   e.setAttribute(a.name,x)}
  rendre(c,v,e);out.appendChild(e)}
}
const brancher=e=>{for(const k in e._ev||{})e['on'+k]=e._ev[k];if('_coche' in e)e.checked=e._coche;for(const c of e.children)brancher(c)};
function fusion(a,b){
 const A=[...a.childNodes],B=[...b.childNodes];
 B.forEach((n,i)=>{const o=A[i];
  if(!o){a.appendChild(n);if(n.nodeType===1)brancher(n);return}
  if(o.nodeType!==n.nodeType||o.nodeName!==n.nodeName||(n.nodeType===1&&n.getAttribute('name')!==o.getAttribute('name'))){a.replaceChild(n,o);if(n.nodeType===1)brancher(n);return}
  if(n.nodeType===3){if(o.data!==n.data)o.data=n.data;return}
  for(const x of n.attributes)if(o.getAttribute(x.name)!==x.value)o.setAttribute(x.name,x.value);
  for(const x of [...o.attributes])if(!n.hasAttribute(x.name))o.removeAttribute(x.name);
  o._ev=n._ev;for(const k in n._ev)o['on'+k]=n._ev[k];
  if('_coche' in n)o.checked=n._coche;
  fusion(o,n)});
 A.slice(B.length).forEach(o=>o.remove());
}
const racine=document.getElementById('site'),modele=document.getElementById('modele').content;
let app,ecranVu;
function dessiner(){const v=app.renderVals(),f=document.createDocumentFragment();rendre(modele,v,f);
 const vu=[v.estAccueil,v.estProduit,v.estPanier,v.estMerci,v.vide].join();
 if(vu!==ecranVu){racine.replaceChildren(f);[...racine.children].forEach(brancher);ecranVu=vu}else fusion(racine,f)}
app=new Component({ecran:location.hash.slice(1)||'accueil'});dessiner();
