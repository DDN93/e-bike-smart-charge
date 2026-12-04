# Ripristino della versione per Cola Bear 2.0

Questa cartella conserva **Varstrom Smart Charge 1.4.0**, in italiano, con il riferimento **COLA BEAR 2.0**, le risorse gzip e il logo Varstrom sulla Home. Il file installabile è la copia già verificata sulla presa: non è la versione generica inglese del progetto principale.

## 1. Recupera i file da GitHub

Scarica lo ZIP dedicato `Varstrom_Smart_Charge_Cola_Bear_2.0_v1.4.0.zip` indicato nel README ed estrailo. Il file da installare è:

```text
dist/Varstrom_Smart_Charge.js
```

`Varstrom_Anteprima_v1.4.0.html` è soltanto una simulazione apribile nel browser. Non va caricato come script sulla Shelly.

Per controllare la copia prima del ripristino, dalla cartella estratta esegui:

```sh
python tools/check_archive.py
```

Il controllo è locale e non comanda la presa. Il codice installabile deve avere 56.900 byte e SHA256:

```text
9ac6cd8872ecdbdea1be86f99712977445424a2800401650e3767b262d973f6a
```

## 2. Prepara la presa

Scollega fisicamente il caricabatterie dalla Shelly e lascia il relè spento durante il ripristino e le verifiche di riavvio.

La copia è stata collaudata su **Shelly Plug M Gen3 EU, modello S3PL-30110EU, firmware ufficiale stabile 2.2.0**. Il codice storico riconosce anche Plug S Gen3 EU e dichiara un minimo 1.5.0, ma quei modelli/firmware non costituiscono il collaudo di questo archivio. Per riprodurre la configurazione verificata usa la Plug M Gen3 EU con firmware ufficiale appropriato.

Apri l'interfaccia nativa Shelly. Se Scripts non è disponibile, controlla firmware e Matter. Prima di disabilitare Matter, verifica se esistono integrazioni che lo usano. Controlla anche scene, pianificazioni, azioni e altri script che possono comandare la stessa uscita; non cancellarli automaticamente.

## 3. Ripristina lo stesso script

Se esiste già **Varstrom Smart Charge**, conserva il suo ID: nella configurazione originale è **1**. Salva il codice esistente, arresta lo script, sostituiscine tutto il contenuto con `dist/Varstrom_Smart_Charge.js`, salva e avvialo.

Non cancellare lo slot e non creare un duplicato per sostituire un'installazione esistente. Impostazioni, calibrazione e riepilogo compatibili rimangono nella memoria dello stesso slot. L'installatore storico `tools/install.py` serve alle nuove installazioni e non va usato per aggiornare uno script esistente.

Su una presa nuova o resettata crea uno script chiamato **Varstrom Smart Charge**, incolla il file completo, salva e avvia. Annota l'ID assegnato: potrebbe essere diverso da 1. Abilita **Run on startup**. Mantieni **Auto ON nativo disabilitato**.

Apri:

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
