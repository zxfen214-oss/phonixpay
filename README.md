# Phoenix Pay

create me a banking transfer website called "PhonixPay". the logo of PhonixPay is: https://ibb.co/8nrX25tb. the website is minimalstic and do not add bloatware to it. First, when you see the website, their is a register/log in. you register by entering your username, your club name, your password, and email. and instead of done, it says set up face id. you click on it, and IT HAS A PERFECTLY RECOGNIZABLE FACIAL RECOGNIZATION SYSTEM, and when you complete the FACE ID SCAN, then you can click create account.

In the home, you have 2 options, Transfer and See previous transactions.

In transfer, you can click on it, it goes to a page, which shows:

1. Enter Username of person you are sending
2. The amount your sending
3. Then you click Done, then it verifies your face id, to see if it is really you, and it plays this animation , after the aniimation finishes it plays the sound effect: https://www.myinstants.com/en/instant/apple-pay-original-30579/?utm_source=copy&utm_medium=share and then it shows a success page, where users can screenshot and send to the person so that they can see.
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Face ID Animation</title>
<style>
  /* Colors */
  :root {
    --blue: #0aaaf7;
    --purple: #ea54ea;
    --green: #88ef88;
    --complete: #FFF;
  }

  body, html {
    margin: 0;
    padding: 0;
    height: 100%;
    display: flex;
    background: #ededed;
    justify-content: center;
    align-items: center;
  }

  .face-id-wrapper {
    width: 80px;
    height: 80px;
    position: relative;
  }

  .face-id-wrapper svg {
    position: absolute;
    fill: #aaa;
    stroke: #aaa;
  }

  /* Face ID default animation */
  .face-id-wrapper.active .face-id-default {
    opacity: 0;
    transform: scale(1.2);
    transition: opacity 0.6s, transform 0.5s;
    fill: lightblue;
    stroke: lightblue;
  }

  /* Circles */
  .circle {
    border-radius: 50%;
    border: 3px solid #000;
    width: 80px;
    height: 80px;
    background: transparent;
    box-sizing: border-box;
    position: absolute;
    opacity: 0;
  }

  .active .circle {
    opacity: 1;
    transition: opacity 0.3s, transform 1s;
  }

  .circle.green { border: 3px solid var(--green); }
  .circle.blue { border: 3px solid var(--blue); }
  .circle.purple { border: 3px solid var(--purple); }

  .active .circle.green { transform: rotateX(360deg); }
  .active .circle.blue { transform: rotateY(360deg); }
  .active .circle.purple { transform: rotateY(360deg) rotateX(360deg); }

  .completed .circle.purple {
    border: 3px solid var(--complete);
    transition: border 0.3s;
  }

  /* Tick mark */
  .path-tick {
    opacity: 0;
  }

  .completed .path-tick {
    stroke-dasharray: 49.5;
    stroke-dashoffset: 0;
    animation: dash 0.3s linear forwards;
    stroke-opacity: 1;
    opacity: 1;
  }

  @keyframes dash {
    0% { stroke-dashoffset: 49.5; stroke-opacity: 1; }
    60% { stroke-dashoffset: 49.5; }
    100% { stroke-dashoffset: 0; stroke-opacity: 1; }
  }

</style>
</head>
<body>

<div class="face-id-wrapper">
  <!-- Face ID Icon -->
  <svg class="face-id-default" version="1.1" viewBox="0 0 30 30" >
    <path d="M12.062 20c.688.5 1.688 1 2.938 1s2.25-.5 2.938-1M20 12v2M10 12v2M15 12v4a1 1 0 0 1-1 1" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" stroke-miterlimit="10"/>
    <g fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" stroke-miterlimit="10">
      <path d="M26 9V6a2 2 0 0 0-2-2h-3M9 4H6a2 2 0 0 0-2 2v3M21 26h3a2 2 0 0 0 2-2v-3M4 21v3a2 2 0 0 0 2 2h3"/>
    </g>
  </svg>

  <!-- Circles -->
  <div class="circle green"></div>
  <div class="circle blue"></div>
  <div class="circle purple"></div>

  <!-- Tick -->
  <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80">
    <path class="path-tick" stroke="#FFF" stroke-width="5" fill="none" stroke-linecap="butt" stroke-linejoin="butt" d="M 25,45 35,55 60,30"/>
  </svg>
</div>

<script>
  let timer;
  const faceId = document.querySelector('.face-id-wrapper');

  faceId.addEventListener('mouseenter', function() {
    this.classList.add('active'); 
    timer = setTimeout(() => {
      this.classList.add('completed');
    }, 800); // faster
  });

  faceId.addEventListener('mouseleave', function() {
    clearTimeout(timer);
    this.classList.remove('active');
    this.classList.remove('completed');
  });
</script>

</body>
</html>

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://phonixpay.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/59b558df-3401-44fc-b188-9ae2b89c9027).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
