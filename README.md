# My-first-repo
practice account for learning Git
cd ~
git clone https://YOUR_TOKEN@github.com/marsgebrehiwet-cmd/My-first-repo.git
cd ~/My-first-repo
git pull
mkdir -p cyber-assessment
cd cyber-assessment

cat > 0-unique << 'EOF'
#!/bin/bash
uniq -u <(sort)
EOF

cat > 1-port_listening_on_localhost << 'EOF'
#!/usr/bin/env bash
nc -l localhost 98
EOF

cat > 2-fizzbuzz << 'EOF'
#!/bin/bash
for i in {1..100}
do
  if (( i % 15 == 0 ))
  then
    echo "FizzBuzz"
  elif (( i % 3 == 0 ))
  then
    echo "Fizz"
  elif (( i % 5 == 0 ))
  then
    echo "Buzz"
  else
    echo "$i"
  fi
done
EOF

chmod +x 0-unique 1-port_listening_on_localhost 2-fizzbuzz
cd ~/My-first-repo
git config --global user.name "marsgebrehiwet-cmd"
git config --global user.email "you@example.com"
git add .
git commit -m 'cyber-assessment tasks'
git push
