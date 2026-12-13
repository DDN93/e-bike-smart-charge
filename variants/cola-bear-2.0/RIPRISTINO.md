# Ripristino della versione per Cola Bear 2.0

**Se la presa funziona già, lasciala così.** Il 13 dicembre 2026 è stato aggiornato l’installatore per computer alla **revisione 2**. Il programma sulla presa resta **Varstrom Smart Charge 1.4.0**, con l’interfaccia italiana, la scritta COLA BEAR 2.0 e il logo Varstrom.

| Situazione | Cosa fare |
| --- | --- |
| L’app si apre e funziona | Nessuna operazione |
| Lo script esiste ma devi ripristinarne il codice | Segui il punto 3A e conserva lo stesso ID |
| La presa è nuova o è stata azzerata e lo script manca | Segui il punto 3B con il nuovo installatore |
| L’installazione si è interrotta | Prima di riprovare, leggi il punto 3C |

## 1. Recupera i file da GitHub

Scarica lo [ZIP di ripristino Cola Bear 2.0](https://raw.githubusercontent.com/DDN93/e-bike-smart-charge/main/variants/cola-bear-2.0/Varstrom_Smart_Charge_Cola_Bear_2.0_v1.4.0.zip) ed estrailo in una cartella nuova. Il nome dello ZIP contiene la versione del programma sulla presa e rimane uguale. Se hai una copia di prima del 13 dicembre 2026, scarica quella aggiornata.

Apri la cartella `cola-bear-2.0`. Il programma da caricare sulla presa è questo file.

```text
dist/Varstrom_Smart_Charge.js
```

`Varstrom_Anteprima_v1.4.0.html` è soltanto una simulazione apribile nel browser. Non va caricato come script sulla Shelly.

Puoi verificare lo ZIP estratto anche senza avere la Shelly a portata di mano. Su Windows apri il terminale nella cartella `cola-bear-2.0` e usa Python 3.9 o successivo. Puoi sostituire `python` con `py`.

```sh
python tools/install.py --version
python tools/check_archive.py
```

Questi due comandi funzionano senza rete. Il primo deve indicare **installatore revisione 2**. Il secondo verifica i file estratti. Quando lo ZIP esterno non è nella cartella, `zip_verified: false` è normale. Il codice installabile deve avere 56.900 byte e questa impronta SHA-256.

```text
9ac6cd8872ecdbdea1be86f99712977445424a2800401650e3767b262d973f6a
```

## 2. Prepara la presa

Scollega fisicamente il caricabatterie dalla Shelly e lascia il relè spento durante il ripristino e le verifiche di riavvio.

La copia è stata collaudata su **Shelly Plug M Gen3 EU, modello S3PL-30110EU, firmware ufficiale stabile 2.2.0**. Il codice storico riconosce anche Plug S Gen3 EU e dichiara un minimo 1.5.0, ma quei modelli/firmware non costituiscono il collaudo di questo archivio. Per riprodurre la configurazione verificata usa la Plug M Gen3 EU con firmware ufficiale appropriato.

Apri l'interfaccia nativa Shelly. Se Scripts non è disponibile, controlla firmware e Matter. Prima di disabilitare Matter, verifica se esistono integrazioni che lo usano. Controlla anche scene, pianificazioni, azioni e altri script che possono comandare la stessa uscita; non cancellarli automaticamente.

## 3. Scegli come ripristinare il programma

### 3A. Lo script è ancora presente

Se esiste già **Varstrom Smart Charge**, conserva il suo ID. Nella configurazione originale è **1**. Non usare `--install` e non cancellare lo script. Se devi sostituire il codice, salva prima una copia, arresta lo script, incolla il contenuto completo di `dist/Varstrom_Smart_Charge.js` nello stesso script, salva e avvialo. Controlla che **Run on startup** sia abilitato. In questo modo conservi le impostazioni, la calibrazione e il riepilogo compatibili presenti in quello spazio.

### 3B. Presa nuova o azzerata, senza lo script

Collega il computer alla rete della Shelly. Con il collegamento diretto usa l’indirizzo indicato qui sotto. Se usi il router, sostituiscilo in entrambi i comandi con l’indirizzo della presa. Sono due passaggi separati.

**1. Controlla la compatibilità.** Questo comando legge lo stato della presa senza modificarlo.

```sh
python tools/install.py --host 192.168.33.1 --check
```

Se trovi uno script esistente, torna al punto 3A. Se mancano operazioni richieste, controlla autorizzazioni, firmware e Matter. Prosegui solo dopo una verifica riuscita, con relè **SPENTO** e caricabatterie fisicamente scollegato.

**2. Installa il programma.** Esegui il secondo comando soltanto se devi creare lo script.

```sh
python tools/install.py --host 192.168.33.1 --install
```

L’installatore controlla il file locale, poi salva la configurazione dell’uscita in `backup_configurazione_shelly.json` o in una copia con data e numero progressivo. Crea lo script, rilegge il codice caricato e lo confronta con il file. Verifica l’avvio a relè spento e le nove risorse dell’interfaccia, poi abilita l’avvio automatico del servizio. Non avvia una ricarica. Al termine salva l’indirizzo e l’ID in `installazione_riuscita.json`. Conserva questi file in privato.

In alternativa puoi creare lo script a mano dalla pagina Shelly con il metodo A di `LEGGIMI.html`. Scegli un solo metodo. Il nuovo ID potrebbe essere diverso da 1.

### 3C. L’installazione si è interrotta

Lascia scollegato il caricabatterie. Dalla prima richiesta di configurazione l’installatore tenta di spegnere il relè in caso di errore. Solo se conosce l’ID del nuovo script tenta anche di disabilitarne l’avvio automatico e fermarlo. Non elimina script e non ripristina automaticamente le impostazioni precedenti.

Una risposta persa può nascondere una modifica già avvenuta. Anche senza un ID comunicato potrebbe essere stato creato uno script. Controlla il relè, le impostazioni dell’uscita e la lista **Scripts** nella pagina Shelly prima di ripetere l’operazione. Se lo script è presente, segui il punto 3A. Non considerare il tentativo di spegnimento una conferma dello stato fisico.

### 3D. Apri l’interfaccia

Dopo il completamento mantieni **Auto ON** disabilitato. Usa l’indirizzo stampato dall’installatore oppure componilo così.

```text
http://<IP-DELLA-PRESA>/script/<ID>/ui
```

Sostituisci IP e ID con quelli della presa. Non aggiungere una barra dopo `ui`.

## 4. Reinserisci il profilo Cola Bear, se necessario

Se i dati erano ancora nello stesso slot, controllali senza sovrascriverli. Dopo un reset o una nuova installazione, apri Impostazioni e usa i dati delle etichette del tuo esemplare. Il profilo di riferimento conservato in `profile.json` è:

| Campo | Valore della configurazione verificata |
| --- | --- |
| Tensione nominale della batteria | 48 V |
| Capacità della batteria | 20 Ah |
| Corrente del caricabatterie | 3 A |
| Rendimento iniziale stimato | 90% |
| Durata massima in modalità completa | 8 ore |
| Arresto per basso assorbimento | Disabilitato |

Il caricabatterie riporta **54,6 V / 3 A**: nel campo della tensione nominale della batteria va **48 V**, non 54,6 V. Il 90% è una stima iniziale del rendimento. Conferma di aver verificato le etichette e salva.

Il profilo è documentazione: il download non lo applica e non programma una ricarica. Se batteria o caricabatterie sono stati sostituiti, aggiorna i valori dalle nuove etichette. La calibrazione e lo storico della presa non sono stati pubblicati in questo archivio.

## 5. Verifica prima di ricollegare il caricabatterie

Con il caricabatterie ancora scollegato controlla:

1. Script in esecuzione senza errori.
2. Pagina collegata, stato **Pronta** e **Presa spenta**.
3. Parametri corretti e nessuna sessione attiva o programmata.
4. Script ancora attivo dopo aver caricato l'intera interfaccia.
5. Dopo un riavvio controllato, servizio partito automaticamente e relè ancora spento.

Il servizio riparte all'alimentazione quando Run on startup è abilitato. Una ricarica interrotta o in attesa non riprende automaticamente dopo un riavvio. Non avviare una ricarica reale per provare il ripristino.

## 6. Collegamento diretto in garage

Abilita e proteggi l'access point dalla configurazione nativa Shelly usando una password tua. Il repository non contiene né ripristina la password Wi-Fi o quella amministratore.

Collega il telefono alla rete indicata sulla tua presa, normalmente `ShellyPlugMG3-XXXXXXXXXXXX`, e mantieni la connessione anche senza Internet. Se l'ID è 1, apri:

```text
http://192.168.33.1/script/1/ui
```

Se l'ID è diverso, sostituiscilo nel percorso. Dalla rete del router usa invece l'indirizzo LAN attuale della presa, che non è incluso nel backup pubblico.

Per il collegamento sulla Home: in Chrome usa Aggiungi a schermata Home/Crea scorciatoia; in Safari usa Condividi/Aggiungi alla schermata Home. Il logo viene servito dalla presa. Se compare un'icona precedente, elimina soltanto la vecchia scorciatoia e creala di nuovo. Il collegamento non seleziona il Wi-Fi automaticamente.

## Provenienza e limiti del backup

Il codice era stato riletto integralmente dalla Shelly dopo l'aggiunta del logo e confrontato byte per byte con il file locale. Durante questa archiviazione la presa non era raggiungibile; il proprietario ha confermato che lo script non era stato modificato.

Non sono stati pubblicati password, SSID effettivo, MAC/seriale, indirizzo LAN domestico, token della pagina, storico, sessioni o configurazione completa del dispositivo. Per una descrizione degli algoritmi e delle stime consulta anche `LEGGIMI.html`. La percentuale della batteria resta una stima basata sull'energia AC: il programma non legge il BMS.
