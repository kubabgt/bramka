# 🔌 Bramka

Układy logiczne do poklikania w przeglądarce. Zaczynasz od jednej bramki NAND, a kończysz na sumatorze, komórce pamięci i liczniku. Fajna sprawa, jak ktoś ma akurat technikę cyfrową i woli zobaczyć, niż wkuwać tabelki.

### 👉 [Otwórz Bramkę](https://kubabgt.github.io/bramka/)

![Czterobitowy licznik z wyświetlaczem w trybie swobodnym](img/zrzut.jpg)

## ✨ Co tu jest

- 14 misji z tabelą prawdy i podpowiedziami, a za małą liczbę bramek są gwiazdki
- tryb swobodny: zegar, przerzutnik D i wyświetlacz siedmiosegmentowy
- sygnały widać na żywo, nawet jak układ ma sprzężenie zwrotne
- cofanie, autozapis i link, w którym siedzi cały układ
- działa na myszce i na telefonie

## 🤓 Jak to działa (w skrócie)

Bramki przeliczają się w kółko, aż nic się już nie zmienia. Jak się nie uspokoją, program mówi, że sygnał krąży w pętli.

Przerzutniki najpierw wszystkie naraz czytają wejścia, a dopiero potem zmieniają wyjścia. Dzięki temu rejestr przesuwny przesuwa się o jeden bit na takt, a nie o wszystkie naraz.

Testy budują rozwiązanie każdej misji i sprawdzają, czy da się w niej zdobyć trzy gwiazdki.

## 📁 Co jest w folderach

| Gdzie | Co tam jest |
| --- | --- |
| `js/engine.js` | silnik, czyli całe liczenie sygnałów |
| `js/levels.js` | misje |
| `js/app.js` | rysowanie, przeciąganie i kable |
| `test/` | testy silnika i misji |
| `css/` | wygląd strony |
| `img/` | zrzuty do tego README |
| `index.html` | strona, od niej wszystko startuje |

## 🚀 Jak odpalić u siebie

Nic nie trzeba instalować ani budować, wystarczy zwykły serwer plików:

```
python -m http.server
```

i wchodzisz na http://localhost:8000. Testy (potrzebny Node): `npm test`.
